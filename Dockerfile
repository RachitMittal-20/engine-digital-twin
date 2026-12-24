# syntax=docker/dockerfile:1
# check=skip=FromPlatformFlagConstDisallowed
#
# The API, the model, the replay data and the built web app in one Linux image (ADR-0055, docs/RUNNING.md). Render
# builds it from the repository; the same image runs anywhere:
#   docker build -t engine-twin . && docker run --rm -p 10000:10000 engine-twin      -> http://localhost:10000
#
# The build stages run on the builder's own CPU ($BUILDPLATFORM) and cross-publish, so an Apple silicon Mac does not
# emulate the compilers. The final stage is always amd64, because the publish is linux-x64 whatever the builder is.

# ---- 1. Web app: web/dist ------------------------------------------------------------------------------------------
FROM --platform=$BUILDPLATFORM node:24-slim AS web
WORKDIR /src/web
# The lock file alone first: a change to our code does not download the packages again.
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
# No VITE_API_BASE: this copy is served by the API itself, so it calls its own origin.
RUN npm run build

# ---- 2. Replay data and the published API --------------------------------------------------------------------------
FROM --platform=$BUILDPLATFORM mcr.microsoft.com/dotnet/sdk:10.0 AS build
RUN apt-get update && apt-get install -y --no-install-recommends curl unzip && rm -rf /var/lib/apt/lists/*

# C-MAPSS is not in git and its licence is not specified (ADR-0002), so it is fetched from NASA here. The hashes are
# those in .github/workflows/release.yml: sha256sum fails the build if the download is not the data the model knows.
# --retry-all-errors: without it curl does not try again when the connection is refused.
WORKDIR /data
COPY <<'SHA256' SHA256SUMS
299babd63c8d987cef079c4a425429f33b3a34797d803bbe2ad48c29dbd0d790  test_FD003.txt
df1e0566306b174a2de41c67a3e7a51877889598b78643fc3e5685259091b7cb  RUL_FD003.txt
SHA256
RUN curl -fsSL --retry 3 --retry-all-errors --retry-delay 10 -o /tmp/cmapss.zip https://data.nasa.gov/docs/legacy/CMAPSSData.zip \
    && unzip -q /tmp/cmapss.zip test_FD003.txt RUL_FD003.txt \
    && sha256sum -c SHA256SUMS \
    && rm /tmp/cmapss.zip SHA256SUMS

WORKDIR /src
# Project files alone first, so packages are restored again only when one of them changes.
COPY global.json ./
COPY server/Directory.Build.props server/Directory.Packages.props server/
COPY server/packaging/ server/packaging/
COPY server/src/EngineTwin.Core/EngineTwin.Core.csproj server/src/EngineTwin.Core/
COPY server/src/EngineTwin.Api/EngineTwin.Api.csproj server/src/EngineTwin.Api/
RUN dotnet restore server/src/EngineTwin.Api -r linux-x64 -p:PublishReadyToRun=true

COPY ml/artifacts/ ml/artifacts/
COPY server/src/ server/src/
COPY --from=web /src/web/dist/ web/dist/
# server/packaging/Package.targets copies web/dist into wwwroot/. Workstation GC: the server GC that ASP.NET Core
# defaults to trades memory for throughput, and Render's free plan has 512 MB.
RUN dotnet publish server/src/EngineTwin.Api -c Release -r linux-x64 --self-contained false --no-restore \
        -p:ServerGarbageCollection=false -o /app
# cmapss/ beside the program is where the replay looks first (FleetReplayService.ResolveDataDirectory).
RUN mkdir /app/cmapss && cp /data/test_FD003.txt /data/RUL_FD003.txt /app/cmapss/

# ---- 3. What runs ---------------------------------------------------------------------------------------------------
FROM --platform=linux/amd64 mcr.microsoft.com/dotnet/aspnet:10.0 AS runtime
WORKDIR /app
COPY --from=build /app ./

# Urls is emptied because appsettings.Production.json sets it to localhost:5080 for the Windows package, and Urls wins
# over ASPNETCORE_HTTP_PORTS: the container would answer nobody. 10000 is the port Render expects.
# OpenBrowser=false states what already holds on Linux (Hosting/BrowserLaunch.cs opens a browser on Windows only).
# Settings do not change inside a container, so the file watchers, a limited resource on shared hosts, are not started.
ENV ASPNETCORE_ENVIRONMENT=Production \
    ASPNETCORE_HTTP_PORTS=10000 \
    Urls="" \
    OpenBrowser=false \
    DOTNET_hostBuilder__reloadConfigOnChange=false
EXPOSE 10000

# The non-root account that the .NET images provide.
USER $APP_UID
ENTRYPOINT ["dotnet", "EngineDigitalTwin.dll"]
