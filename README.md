# Model Compare

**See what changed between two versions of a Revit model, then jump straight to it in Revit.** Compare two IFC files (or two Revit snapshots), click a changed element, and the add-in opens a 3D view with a Section Box around it. No more hunting.

![Model Compare demo: load two versions, compare, click a change](docs/images/demo.gif)

- **Jump to Revit** (the main feature): one click on a change opens a 3D view in Revit with the Section Box already around the element, found by its GUID / UniqueId.
- Compare two IFC files, or two Revit **snapshots** (no IFC export needed, also for cloud models). Snapshots are kept per project and model, taken only when you press **Snapshot**.
- **Team view**: the newest snapshot of every discipline (ARC, C&S, ME, ...) of a project opens together as one picture, lined up by shared coordinates. Everybody saves snapshots of their own model into one shared folder.
- **Show in Web**: select elements in Revit and see them in the web app, cut by the same Section Box.
- Updates without closing Revit: **Reload** and **Check for Updates** load a new add-in version while Revit and your model stay open.
- Dalux-style viewer: visibility tree, colour by discipline, section cuts on X / Y / Z, filters, isolate / hide / ghost, measure, undo / redo.
- Clash page (ARC / CST / MEP), team issues shared through a synced folder, Excel and PDF reports.
- Everything runs offline on your PC. No model data leaves the machine.

> **Open and closed parts.** The web app in this repository (viewer, compare, clash, issues, reports) is open source under the **MIT License**.
> The **Revit add-in is closed source**. It is not in this repository. It is free to use and is published as ready-built DLLs on the [Releases](../../releases) page, under the terms of `EULA.txt` inside each release.

## Quickstart (3 steps)
**Needs:** Windows 10/11, Chrome or Edge, and for Jump / Section Box Autodesk Revit **2020 to 2027**. No admin rights, no .NET SDK.

1. Download `ModelCompare_<version>.zip` from [Releases](../../releases), right-click > **Extract All** into a normal folder (not inside the zip, not a network drive).
2. Close Revit and double-click `Install-ModelCompare.bat`.
3. Open Revit and choose **Always Load**. Click **Add-Ins > Model Compare > Model Compare**: the web app opens in your browser. Add two IFC files (or snapshots) and press **Compare**.

**Windows SmartScreen or antivirus warns?** The DLLs are not code-signed yet, so Windows may say "unknown publisher". Right-click the downloaded zip > Properties > tick **Unblock** before extracting (the installer also does this for the extracted files). Compare the zip's SHA-256 with the `.sha256` file on the release page if you want to verify it. In Revit, the "unsigned add-in" prompt appears once: choose **Always Load**.

**No Revit, or just want to look first?** Double-click `Start-WebApp.bat` (in the zip or the repo), open http://localhost:48592/app and load the files in `examples/Substation/` (see below). Only Jump / Section Box / Snapshots need the add-in.

## Try it in one minute (sample files)
`examples/Substation/` has a small synthetic 2-storey substation (made by `examples/make-substation.py`, no real project data):
- **Compare**: file A `Substation_MEP.ifc`, file B `Substation_MEP_rev2.ifc`. You get 3 geometry changes (a transformer, a light fitting, a duct).
- **Clash**: add `Substation_ARC.ifc`, `Substation_CST.ifc`, `Substation_MEP.ifc` in their own discipline boxes and press **Run clash tests**. You get 10 clashes in 8 groups.

![Locations](docs/images/locations.png)

![Clash groups](docs/images/clash.png)

## Limits (so you know before you try)
- Tested with IFC2X3 exports from Revit, about 10 000 elements and 1.5 million faces. Bigger models work but load slower and use more browser memory (the IFC is read in your browser).
- Windows only for the add-in. Chrome or Edge only for the web app (shared issue folders use the File System Access API).
- The first Jump in a Revit session takes about 30 s (the add-in indexes the model and loaded links); later jumps take under a second.
- Snapshots keep a reduced 3D mesh per element (a small share of its smallest size is the allowed error, a 100 mm pipe stays round). Only elements with no 3D shape at all stay boxes. Geometry changes are found by size, position, volume and area, not by exact surface. Browsers draw a few million triangles, so very big models are simplified a little more until they fit.
- Comparing a snapshot with an IFC file compares data, added and deleted elements only (no geometry changes).
- Not yet verified in real Revit: older cloud versions from Version history, and UniqueId stability across cloud versions. Manual snapshots are verified. Team view with rotated models was tested on synthetic files only.
- There is no automatic snapshot: a snapshot is taken only when you press **Snapshot**.

## How it is built
```
 Browser (this repo, MIT)                       Revit (closed-source add-in)
 index.html + web-ifc-assets/                   ModelCompare add-in (DLL from Releases)
  - web-ifc (WASM) reads IFC                      - HTTP bridge on http://localhost:48591
  - compare.js diff by GlobalId/geometry  <---->  - /focus     section box + select
  - three.js viewer, section, filters             - /colorize  colour changed elements
  - clash, issues, Excel / PDF                    - /snapshot(s) save and list snapshots
                                                  - /selection  selected elements + Section Box (Show in Web)
```
The web app is plain ES modules with no build step and works offline. It talks to the add-in only over `localhost`; if the add-in is not running, everything except Jump / Colorize / Snapshots still works. You can read and change the whole web side, or reuse `compare.js` and `snapshot.js` in your own workflow.

## Documentation
[docs/GUIDE.md](docs/GUIDE.md) (English) · [docs/HUONG_DAN.md](docs/HUONG_DAN.md) (Tiếng Việt) · [docs/CHANGELOG.md](docs/CHANGELOG.md)

## Tests
`for f in tests/*.test.mjs; do node --test $f; done`, see [tests/README.md](tests/README.md).

## Feedback and contributing
Found a bug or want a feature? [Open an issue](../../issues/new/choose) (the template asks for the tool version, Revit version and a screenshot). Pull requests are welcome for the web app. The add-in source is not public, but add-in bugs can be reported as issues too.

## License
Web app: **MIT**, see [LICENSE](LICENSE). Bundled libraries keep their own licenses, see [docs/THIRD_PARTY_LICENSES.md](docs/THIRD_PARTY_LICENSES.md). Revit add-in (release downloads only): **EULA**, see `EULA.txt` in the release.

## Support / Ủng hộ
Model Compare is free. If it saves you time, you can support its development by a bank transfer:
Công cụ này miễn phí. Nếu thấy hữu ích, bạn có thể ủng hộ tác giả qua chuyển khoản:

- Bank Name: Military Commercial Joint Stock Bank (MB Bank)
- Account Holder: NGUYEN SY KHAI
- Account Number: 999262002
- SWIFT Code: MSCBVNVX
- Receiving Currency: VND
- Note: If sending via Wise, please select VND as the receiving currency.

VietQR (Vietnam):

<img src="docs/images/donate-qr.png" alt="VietQR donate" width="300">
