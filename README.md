# Model Compare

**Version 1.0.0** · see [CHANGELOG](docs/CHANGELOG.md)

Compare two versions of an IFC model exported from Revit in a web viewer, then jump straight
to any changed element in Revit: the add-in opens a 3D view with a Section Box around it, so
you don't have to hunt for it.

Also included: a one-model View mode (Dalux-style), section tools and filters, a Clash page
(ARC / CST / MEP), team Issues shared through a synced folder, and Excel / PDF reports.
Everything runs offline on your PC; no model data leaves the machine.

## What you need
- Windows with Autodesk Revit 2020–2027 (for the Jump / Section Box features).
- Chrome or Edge.
- To build the add-in: the .NET SDK 8 or later (10 for Revit 2027). This repository does
  **not** include prebuilt DLLs.

## Build and install the Revit add-in
1. Close Revit.
2. In PowerShell, from the repository folder:
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\scripts\Install-ModelCompare.ps1 -Build
   ```
   For each installed Revit version it builds `SGValidateRevitBridge` against that Revit's API
   (net48 for 2020–2024, net8.0 for 2025–2026, net10.0 for 2027), copies it to
   `%APPDATA%\Autodesk\Revit\Addins\<year>\ModelCompare\` and adds `ModelCompare.addin`.
   Limit versions with `-RevitVersions 2024,2026`.
3. Open Revit and choose **Always Load**. The ribbon shows **Add-Ins > Model Compare**.

To build one version by hand:
```powershell
dotnet build SGValidateRevitBridge\SGValidateRevitBridge.csproj -c Release -p:RevitVersion=2026 -o build\Revit2026
```
Without Revit installed, the project falls back to the Nice3point.Revit.Api reference packages.

If you put the DLLs in `prebuilt\Revit<year>\`, `Install-ModelCompare.bat` installs them
without needing the SDK.

## Open the web app
- **Through Revit (recommended):** click **Add-Ins > Model Compare > Model Compare**. The
  browser opens http://localhost:48591/app, served by the add-in.
- **Without Revit:** double-click `Start-WebApp.bat` and open http://localhost:48592/app.
- Don't open `index.html` straight from disk (file://); the browser can't load IFC files that way.
  A single-file build that does work by double-click can be made with
  `node scripts/build-single-html.cjs` (needs Node.js).

## Documentation
- [docs/GUIDE.md](docs/GUIDE.md): user guide (English).
- [docs/HUONG_DAN.md](docs/HUONG_DAN.md): hướng dẫn sử dụng (tiếng Việt).
- [docs/AGENT_HANDOFF.md](docs/AGENT_HANDOFF.md): notes for an AI coding agent helping with install and tests.

## Repository layout
| Path | Contents |
|---|---|
| `index.html`, `web-ifc-assets/` | Web app (three.js + web-ifc WASM, offline) |
| `SGValidateRevitBridge/` | Revit add-in source (C#), local bridge on `localhost:48591` |
| `scripts/` | Install, local web server and single-file build scripts |
| `Install-ModelCompare.bat`, `Start-WebApp.bat` | Double-click launchers for the scripts |
| `docs/` | Guides, changelog and third-party licenses |

## License
MIT, see [LICENSE](LICENSE). Bundled libraries keep their own licenses, see
[docs/THIRD_PARTY_LICENSES.md](docs/THIRD_PARTY_LICENSES.md).
