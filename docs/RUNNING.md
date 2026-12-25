# Running Engine Digital Twin

Two ways to run it yourself: from source (macOS, Linux, Windows) or the packaged Windows zip. To host it, see [Deploy](#deploy).

## Windows zip

Needs 64-bit Windows. Nothing to install: the zip carries the .NET runtime, the model and the replay data.

**Tested on Windows:** release workflow run #1 (a manual `workflow_dispatch` run of commit `c8a8764`) passed on `windows-latest` in 6m56s, including the smoke test (the exe starts, `/health` is ok, `/api/fleet` returns 20 engines, `/` and `/twin` serve the app and its JavaScript bundle, `report.pdf` is a valid PDF) and the real-data tests. The smoke test sends requests and draws no page. **The 3D page has not been tested on Windows graphics hardware.**

1. Download `EngineDigitalTwin-<version>-win-x64.zip` from the repository's **Releases** page (a zip appears there once a version has been [released](#cut-a-release); until then, [build it yourself](#build-the-windows-zip-yourself)).
2. Right-click the zip, **Extract All**. Run it from the extracted folder, not from inside the zip.
3. Run `EngineDigitalTwin.exe`. Windows may stop it the first time: see [Windows SmartScreen](#windows-smartscreen).
4. A console window shows the log, and your default browser opens <http://localhost:5080>.
5. To stop, close the console window (or press Ctrl+C in it).

The app listens on this computer only. It does not need an internet connection once downloaded.

| Need | Do this (in a terminal, in the extracted folder) |
|---|---|
| Port 5080 is taken | `.\EngineDigitalTwin.exe --urls http://localhost:6000` |
| Do not open a browser | `.\EngineDigitalTwin.exe --OpenBrowser=false` |
| The window closed at once | Run `.\EngineDigitalTwin.exe` from a terminal and read the message. A second copy while one is running fails this way: the port is in use. |

`ATTRIBUTION.txt` in the folder gives the data's citation and licence status and the licences of the software inside.

### Windows SmartScreen

The exe is unsigned, so Windows may show **"Windows protected your PC"**. Click **More info**, then **Run anyway**.

It is unsigned because this is a personal demo with no code-signing certificate, so Windows cannot tell who published it. Run it only if you downloaded the zip from this repository or built it yourself. A managed work computer may not offer **Run anyway**; there, run [from source](#from-source) instead.

## From source

### What you need

- .NET 10 SDK (`global.json` pins 10.0.x)
- Node 24
- Linux x64, Windows x64, or macOS on Apple silicon (the ONNX Runtime package has no native library for Intel Macs)
- The C-MAPSS data, which is not in the repository

Python 3.11 is needed only to retrain the model ([ml/README.md](../ml/README.md)).

### Get the data

Download <https://data.nasa.gov/docs/legacy/CMAPSSData.zip> and copy `test_FD003.txt` and `RUL_FD003.txt` into `data/raw/` in the repository. Add `train_FD003.txt` if you want to retrain or to run the calibration test on the training set.

### Run

The commands are the same in a macOS or Linux shell and in Windows PowerShell. From the repository root, start the API:

```bash
dotnet run --project server/src/EngineTwin.Api      # http://localhost:5080, Development, Swagger at /swagger
```

In a second terminal, start the web app:

```bash
cd web
npm install
npm run dev        # open http://localhost:5173 ; /api and /hubs are passed on to the API
```

Port 5080 is used because macOS reserves 5000 for AirPlay. To point the web app at an API elsewhere, set `API_TARGET` to its address before `npm run dev`.

### Test

```bash
dotnet test --solution server/EngineTwin.sln -c Release   # real-data tests skip without data/raw
cd web
npm test
npx tsc -b
```

## Build the Windows zip yourself

Works on any of the three systems (.NET cross-publishes; only running the exe needs Windows). The data must be in `data/raw/`.

```bash
cd web
npm ci
npm run build
cd ..
dotnet publish server/src/EngineTwin.Api -c Release -r win-x64 --self-contained true -p:PublishSingleFile=true -p:PackageZip=true
# -> dist/EngineDigitalTwin-1.0.0-win-x64.zip   (-p:Version=1.2.3 to name it otherwise)
```

Without `-p:PackageZip=true` you get the publish folder with the web app in `wwwroot/`, but no data, attribution or zip. The publish folder is not emptied first, so delete `server/src/EngineTwin.Api/bin/Release/net10.0/win-x64/` for a clean package.

## Cut a release

[.github/workflows/release.yml](../.github/workflows/release.yml) tests everything, builds the zip, starts the exe on a Windows runner and checks it, then publishes the zip as a GitHub Release.

1. Push `main`.
2. Optional, and advised the first time: on GitHub, **Actions → release → Run workflow**. This does everything except the release, and leaves the zip as a workflow artifact.
3. Tag and push the tag:

```bash
git tag v1.0.0
git push origin v1.0.0
```

To redo a failed release, fix the cause and use a new version number.

## Deploy

The web app goes on Vercel and the API on Render, both on free plans. The reasons and the costs are in [ADR-0055](decisions/0055-deploy-web-on-vercel-api-on-render.md). Each host needs the other's address, so create the API first.

**1. API on Render.** New → Web Service, and connect the repository.

| Setting | Value |
|---|---|
| Language | Docker (the `Dockerfile` is at the repository root) |
| Instance type | Free |
| Health check path | `/health` |

The build downloads the replay data from NASA and stops if its checksum is wrong. When it is live, open the Render address: the whole app should work there on its own.

**2. Web on Vercel.** Add New → Project, and import the repository.

| Setting | Value |
|---|---|
| Root directory | `web` (`web/vercel.json` sets the rest) |
| Environment variable | `VITE_API_BASE` = the Render address, e.g. `https://example.onrender.com` |

The value is built into the files, so redeploy after changing it.

**3. Let the web app call the API.** In Render, under Environment, add the Vercel address:

| Variable | Value |
|---|---|
| `Cors__AllowedOrigins__0` | `https://your-project.vercel.app` |

Use `Cors__AllowedOrigins__1`, `__2` and so on for more, such as a custom domain. Give scheme and host only, no path. Vercel's preview deployments have their own addresses and do not work unless listed.

**4. Check it.** Open the Vercel address, wait for **Live** at the top, reload on `/twin`, and open a PDF report from an engine's page.

| What you see | Likely cause |
|---|---|
| "Starting the simulation server…" for up to a minute | Normal after 15 minutes without visitors |
| The same, then "This page did not load" after two minutes | Open the Render address and `/api/ping` there, which should show `{"status":"ok"}`. If both work, `VITE_API_BASE` or `Cors__AllowedOrigins__0` is missing or wrong; the browser console names the blocked origin. |
| `net::ERR_BLOCKED_BY_CLIENT` in the browser console | An ad or tracker blocker refused that request. `/health` is on a common list for `onrender.com`, so the web app asks `/api/ping` instead. If a request under `/api` or `/hubs` is blocked, allow the site in the blocker. |

### Try the image on your computer

```bash
docker build -t engine-twin .
docker run --rm -p 10000:10000 engine-twin      # http://localhost:10000
```

The image is linux/amd64. An Apple silicon Mac runs it under emulation, so it starts more slowly there. To try it at the size of the free plan, add `--cpus=0.1 --memory=512m`; see [the measurements](performance.md#docker-container-at-renders-free-size-adr-0055-2026-12-25) for what to expect.
