# Running Engine Digital Twin

Two ways: from source (macOS, Linux, Windows) or the packaged Windows zip.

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
