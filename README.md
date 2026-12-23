# Model Compare

**See what changed between two versions of a Revit model, then jump straight to it in Revit.** Compare two IFC files (or two Revit snapshots), click a changed element, and the add-in opens a 3D view with a Section Box around it. No more hunting.

<!-- Demo slot, keep it 15 to 30 seconds and under 10 MB.
     docs/images/demo.gif              web app with the sample files: run  node scripts/make-demo-gif.cjs
     docs/images/demo-jump-revit.gif   screen recording with real Revit: Snapshot, change something, Snapshot, Compare,
                                       Jump to Revit. Record 1920x1080 with a sample model only (no project or company names),
                                       then: ffmpeg -i rec.mp4 -vf "fps=8,scale=960:-1:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse" out.gif -->
<img src="docs/images/demo.gif" alt="Web app with the sample files: compare two versions, click a change to see the old and new position, then run a clash check" width="960">

- **Jump to Revit** (the main feature): one click on a change opens a 3D view in Revit with the Section Box already around the element, found by its GUID / UniqueId.
- Compare two IFC files, or two Revit **snapshots** (no IFC export needed, also for cloud models). Snapshots are kept per project and model, taken only when you press **Snapshot**.
- **Team view**: the newest snapshot of every discipline (ARC, C&S, ME, ...) of a project opens together as one picture, lined up by shared coordinates. Everybody saves snapshots of their own model into one shared folder.
- **Show in Web**: select elements in Revit and see them in the web app, cut by the same Section Box.
- Updates without closing Revit: **Reload** and **Check for Updates** load a new add-in version while Revit and your model stay open.
- **Noise** (next release): lists parameters that changed on many elements at once, so you can leave them out of a comparison.
- Dalux-style viewer: visibility tree, colour by discipline, section cuts on X / Y / Z, filters, isolate / hide / ghost, measure, undo / redo.
- Clash page (ARC / CST / MEP) on IFC files or Revit snapshots, team issues shared through a synced folder, Excel and PDF reports.
- Everything runs offline on your PC. No model data leaves the machine.

> **Open and closed parts.** The web app in this repository (viewer, compare, clash, issues, reports) is open source under the **MIT License**.
> The **Revit add-in is closed source**. It is not in this repository. It is free to use and is published as ready-built DLLs on the [Releases](../../releases) page, under the terms of `EULA.txt` inside each release.

> **Which version is this page about?** The latest [release](../../releases/latest) is what you download and install. Lines marked **next release** are already in this repository but not in a release zip yet, see [CHANGELOG](docs/CHANGELOG.md).

## Quickstart (3 steps)
**Needs:** Windows 10 or 11, Chrome or Edge (with WebGL), and for Jump / Section Box / Snapshots Autodesk Revit **2020 to 2027** in its default folder. No admin rights. No .NET SDK, Python or Node: Revit brings the .NET runtime the add-in uses.

1. Download `ModelCompare_<version>.zip` from the [latest release](../../releases/latest), right-click > **Extract All** into a normal folder that you will keep (not inside the zip, not a network drive). The add-in opens the web app from that folder.
2. Close Revit and double-click `Install-ModelCompare.bat`.
3. Open Revit and choose **Always Load**. Click **Add-Ins > Model Compare > Model Compare**: the web app opens in your browser. Add two IFC files (or snapshots) and press **Compare**.

Download the **release zip**, not "Code > Download ZIP": the source download has no add-in.

**Windows SmartScreen, Defender or antivirus warns?** The DLLs are not code-signed yet, so Windows may say "unknown publisher" and an antivirus may flag them by mistake.
- Check the download first: `Get-FileHash .\ModelCompare_<version>.zip` in PowerShell must give the value in the `.sha256` file of the release page.
- Right-click the zip > Properties > tick **Unblock** before extracting (the installer also does this for the extracted files).
- If Defender removed a DLL, you find it in Windows Security > Virus & threat protection > Protection history. Restore it only when the hash above matched; on a company PC ask IT first. Please also [report it](../../issues/new/choose).
- In Revit, the "unsigned add-in" prompt appears once: choose **Always Load**.

**No Revit, or just want to look first?** Download this repository (or the release zip), double-click `Start-WebApp.bat`, open http://localhost:48592/app and load the files in `examples/Substation/` (see below). Only Jump / Section Box / Snapshots need the add-in.

## Upgrading
Versions are `vX.Y.Z`: Z is a fix, Y adds features, X can break something (snapshots, settings). The release notes say when you have to do more than update.

| You have | What to do |
|---|---|
| 1.3.0 or newer | In Revit: **Add-Ins > Model Compare > Check for Updates** (automatic updates are on unless you turned them off). |
| Updating from 1.3.0 to 1.3.5 or newer | Revit must be closed once, because the part that Revit keeps open changed. The add-in says so and installs when you close Revit. |
| 1.2.0 or older | Download the new zip, extract it, close Revit, run `Install-ModelCompare.bat`. |
| The old "SG Validate" add-in | Same as above; the installer removes the old one. |

Your snapshots, settings and shared issue folders stay where they are. Old snapshots still open. A snapshot taken with a newer add-in may need the newer web app, so update everyone who shares a folder. To go back, run the installer of the older zip with Revit closed.

## Try it in one minute (sample files)
`examples/Substation/` has a small synthetic 2-storey substation (made by `examples/make-substation.py`, no real project data):
- **Compare**: file A `Substation_MEP.ifc`, file B `Substation_MEP_rev2.ifc`. You get 3 geometry changes (a transformer, a light fitting, a duct).
- **Clash**: open the **Clash** tab, add `Substation_ARC.ifc`, `Substation_CST.ifc`, `Substation_MEP.ifc` with **+ Add IFC** in their own discipline boxes and press **Run clash tests**. You get 10 clashes in 8 groups.

<img src="docs/images/compare.png" alt="Compare: a moved transformer, old position in blue, new position in red, with its details" width="960">

<img src="docs/images/locations.png" alt="Locations: changes grouped by place, each with Section Box and Jump to Revit" width="960">

<img src="docs/images/clash.png" alt="Clash: a duct through a concrete beam, shown inside its Section Box" width="960">

### Jump to Revit
<img src="docs/images/demo-jump-revit.gif" alt="Snapshot in Revit, compare in the web app, Jump to Revit opens a 3D view with a Section Box around the change" width="960">

Recorded in real Revit with an earlier version of the screens (toolbar and icons have changed since).

## Limitations
**Size and speed**
- IFC files are read inside the browser. Tested with IFC2X3 exports from Revit of about 10 000 elements and 1.5 million faces; bigger files load slower and can run out of browser memory. Snapshots are lighter than IFC for big models.
- A browser draws a few million triangles. Very big models are simplified a little until they fit; only elements with no 3D shape are drawn as boxes.
- A snapshot of a big model with many links takes minutes. It runs in the background with progress and a Cancel button; unchanged links are taken over from the earlier snapshot.
- The first Jump in a Revit session takes about 30 s with release 1.3.5 (the add-in indexes the model and links). **Next release:** elements are looked up directly by id; not yet timed on a real project.

**What it does not do**
- Geometry changes are found by size, position, volume and area, not by exact surface.
- Comparing a snapshot with an IFC file compares data, added and deleted elements only.
- CAD links and imports are not compared, only Revit model elements.
- Clash needs 3D shapes: a snapshot taken with 3D shapes off finds far too many. In release 1.3.5, Clash on snapshots also reports rooms and similar; use IFC files there, or wait for the next release.
- No automatic snapshot: one is taken only when you press **Snapshot**. No batch or command-line mode.
- Windows only for the add-in; Chrome or Edge only for the web app. One Revit session at a time holds the connection (port 48591).

**Not yet verified in real Revit:** Jump from Team view, rotation of models with another project north, host and links together in Revit 2025 and older, older cloud versions from Version history, and UniqueId stability across cloud versions.

## How it works
```mermaid
flowchart LR
  A["Revit: press Snapshot<br/>(or export IFC)"] --> B["Old and new version"]
  B --> C["Compare in the browser"]
  C --> D["Click a change"]
  D --> E["Jump to Revit:<br/>3D view with Section Box"]
  B --> F["Clash check<br/>ARC x CST x MEP"]
  F --> E
```

Two parts: the web app (open source, this repository) and the Revit add-in (closed source, in the release zip). The add-in is a small loader plus a core that can be replaced while Revit is open.

```mermaid
flowchart LR
  subgraph web["Web app in the browser (this repository, MIT)"]
    R["web-ifc: reads IFC<br/>snapshot.js: reads snapshots"] --> CMP["compare.js<br/>clash-engine.js"]
    CMP --> V["three.js viewer, filters,<br/>issues, Excel / PDF"]
    V --> BR["bridge.js"]
  end
  subgraph revit["Revit add-in (closed source)"]
    S["Loader (shell)<br/>stays in Revit"] -->|"loads / Reload"| K["Core: snapshots, Jump,<br/>Show in Web, updates"]
  end
  BR <-->|"localhost:48591 only"| K
  K --> F[("Snapshot folder<br/>(can be shared)")]
  K -.->|"update check"| G["GitHub Releases"]
```

The web app is plain ES modules with no build step and works offline. Everything except Jump, Colorize and Snapshots works without the add-in. The add-in answers only the Model Compare page on your own PC; **next release:** a copy of the page opened from disk (`ModelCompare.html`) asks once for the connection code shown in **Bridge Status**.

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
