# Model Compare

**See what changed between two versions of a Revit model, then jump straight to it in Revit.** Compare two IFC files (or two Revit snapshots), click a changed element, and the add-in opens a 3D view with a Section Box around it. No more hunting.

## [⬇ Download the installer](https://github.com/khai65kdec-art/model-compare/releases/latest/download/Install-ModelCompare.zip)

1. Click the link above to download **Install-ModelCompare.zip**.
2. Right-click it, choose **Extract All**.
3. In the new folder double-click **Install-ModelCompare.bat**, the only file outside the folder `data`.
4. Open Revit and choose **Always Load** if it asks. If Revit was open during an update, click **Add-Ins > Model Compare > Reload**.

No admin rights. For Revit 2020 to 2027 on Windows 10 or 11.

**New here?** Step-by-step guide, one picture per step: [English](docs/GUIDE.md) ([PDF](docs/ModelCompare_UserGuide.pdf)) · [Tiếng Việt](docs/HUONG_DAN.md) ([PDF](docs/ModelCompare_HuongDan.pdf))

**Tiếng Việt:** bấm link tải ở trên, bấm chuột phải vào file zip, chọn **Extract All**, rồi bấm đúp **Install-ModelCompare.bat** trong thư mục mới (file duy nhất nằm ngoài, thư mục `data` chứa dữ liệu). Sau đó mở Revit, vào **Add-Ins > Model Compare**; nếu Revit đang mở sẵn khi cập nhật thì bấm **Reload**.

<!-- Demo slot, keep it 15 to 30 seconds and under 10 MB.
     docs/images/demo.gif              web app with the sample files: run  node scripts/make-demo-gif.cjs
     docs/images/demo-jump-revit.gif   screenshots of real Revit and the web app: Snapshot, change something, Snapshot,
                                       Compare, Jump to Revit. Use a sample model only (no project or company names),
                                       crop to 1280x720, then writeGif() in scripts/demo-frames.cjs.
     Style: dim everything except the point of the step, and give each red frame an arrow and a short label. -->
<img src="docs/images/demo.gif" alt="Web app with the sample files: compare two versions, click a change to see the old and new position, tick it when checked, then run a clash check" width="960">

- **Jump to Revit** (the main feature): one click on a change opens a 3D view in Revit, seen from the same side, with the Section Box already around the element, found by its GUID / UniqueId.
- **Reviewed ticks**: tick each change you have looked at (key R), with a counter and the next one not reviewed.
- **Compare** one model, several models or the whole project, each with its own older version. Finds openings moved inside a wall; an element drawn again in the same place is one change, **Replaced**.
- **Unload / Reload** a model you do not need now, to keep the page light.
- Compare two IFC files, or two Revit **snapshots** (no IFC export needed, also for cloud models). Snapshots are kept per project and model, taken only when you press **Snapshot**.
- **Team view**: the newest snapshot of every discipline (ARC, C&S, ME, ...) of a project opens together as one picture, lined up by shared coordinates. Everyone saves snapshots of their own model into one shared folder.
- **Show in Web**: select elements in Revit and see them in the web app, inside a Section Box around them.
- Updates without closing Revit: **Reload** and **Check for Updates** load a new add-in version while Revit and your model stay open.
- **Detail level**: Coarse, Medium or Fine shapes in the 3D view, so heavy models turn more smoothly. Results do not change.
- **Noise**: lists parameters that changed on many elements at once, so you can leave them out of a comparison.
- Dalux-style viewer: visibility tree, colour by discipline, section cuts on X / Y / Z, filters, isolate / hide / ghost, measure, undo / redo.
- Clash page (ARC / CST / MEP) on IFC files or Revit snapshots, team issues shared through a synced folder, Excel and PDF reports.
- Everything runs offline on your PC. No model data leaves the machine.

> **Open and closed parts.** The web app in this repository (viewer, compare, clash, issues, reports) is open source under the **MIT License**.
> The **Revit add-in is closed source**. It is not in this repository. It is free to use and is published as ready-built DLLs on the [Releases](../../releases) page, under the terms of `EULA.txt` inside each release.

## Install: details
**Needs:** Windows 10 or 11, Chrome or Edge (with WebGL), and for Jump / Section Box / Snapshots Autodesk Revit **2020 to 2027**. No admin rights, no .NET SDK, Python or Node.

- `Install-ModelCompare.bat` is plain text and only copies files: the add-in to `%APPDATA%\Autodesk\Revit\Addins` for every Revit it finds, the web app to `%LOCALAPPDATA%\ModelCompare\app`. You can delete the download afterwards.
- If Revit must be closed first, the installer says so, waits, and then goes on by itself.
- In Revit, **Add-Ins > Model Compare > Model Compare** opens the web app in your browser. Add two IFC files (or snapshots) and press **Compare**.
- Do not use "Code > Download ZIP" or "Source code": they have no add-in.

**Windows SmartScreen, Defender or antivirus warns?** The files are not code-signed yet, so Windows may say "unknown publisher" and an antivirus may flag them by mistake.
- Check the download first: `Get-FileHash .\Install-ModelCompare.zip` in PowerShell must give the SHA-256 in the notes of the [release](../../releases/latest).
- If the installer says that Windows has marked the files (Revit 2020 to 2024): right-click the zip > Properties > tick **Unblock**, then extract it again. Not there, or not allowed on your PC: ask IT.
- If Defender removed a file, you find it in Windows Security > Virus & threat protection > Protection history. Restore it only when the hash above matched; on a company PC, or when a company security scan holds the file, ask IT to check and approve it. Please also [report it](../../issues/new/choose).
- In Revit, the "unsigned add-in" prompt appears once: choose **Always Load**.

**Prefer the full folder, or no Revit?** `ModelCompare_<version>.zip` on the [release page](../../releases/latest) has the same files: extract it into a folder that you keep and run `Install-ModelCompare.bat`, or `Start-WebApp.bat` to use the web app without Revit (http://localhost:48592/app, sample files in `examples/Substation/`). The add-in uses this zip to update itself.


## Upgrading
Versions are `vX.Y.Z`: Z is a fix, Y adds features, X can break something (snapshots, settings). The release notes say when you have to do more than update.

| You have | What to do |
|---|---|
| 1.3.0 or newer | In Revit: **Add-Ins > Model Compare > Check for Updates** (automatic updates are on unless you turned them off). |
| 1.3.x | Revit must be closed once, because the part that Revit keeps open changed in 1.4.0. The add-in says so and installs when you close Revit. From 1.4.0 on, Revit can stay open. |
| 1.2.0 or older | Extract the new `Install-ModelCompare.zip` and run `Install-ModelCompare.bat`. |
| The old "SG Validate" add-in | Same as above; the installer removes the old one. |

Your snapshots, settings and shared issue folders stay where they are. Old snapshots still open. A snapshot taken with a newer add-in may need the newer web app, so update everyone who shares a folder. To go back, run the installer of the older zip with Revit closed.

## Try it in one minute (sample files)
`examples/Substation/` has a small synthetic 2-storey substation (made by `examples/make-substation.py`, no real project data):
- **Compare**: file A `Substation_MEP.ifc`, file B `Substation_MEP_rev2.ifc`. You get 3 geometry changes (a transformer, a light fitting, a duct).
- **Clash**: open the **Clash** tab, add `Substation_ARC.ifc`, `Substation_CST.ifc`, `Substation_MEP.ifc` with **＋ > Add IFC file(s)** on their own discipline lines and press **Run clash tests**. You get 10 clashes in 8 groups, with a table by models, level and type.

<img src="docs/images/compare.png" alt="Compare: a duct that moved down, old position in red, new position in orange, with the exact offset" width="960">

<img src="docs/images/locations.png" alt="Locations: changes grouped by place, each with Section Box and Jump to Revit" width="960">

<img src="docs/images/clash.png" alt="Clash: a duct through a concrete beam, shown inside its Section Box" width="960">

### Jump to Revit
<img src="docs/images/demo-jump-revit.gif" alt="Snapshot in Revit, compare in the web app, Jump to Revit opens a 3D view with a Section Box around the changed column" width="960">

Revit 2026 with a sample model: a column was moved by 2 m between two snapshots.

## Limitations
**Size and speed**
- IFC files are read inside the browser. Tested with IFC2X3 exports from Revit of about 10 000 elements and 1.5 million faces; bigger files load slower and can run out of browser memory. Snapshots are lighter than IFC for big models.
- A browser draws a few million triangles. Very big models are simplified a little until they fit; only elements with no 3D shape are drawn as boxes.
- A snapshot of a big model with many links takes minutes. It runs in the background with progress and a Cancel button; unchanged links are taken over from the earlier snapshot.
- Jump looks an element up directly by its id (not yet timed on a real project). When an element cannot be found that way (IFC without element ids), the add-in reads the whole model and links first, about 30 s or more.

**What it does not do**
- Geometry changes are found by position, size, volume and area, and by the shape itself when both snapshots have **3D shapes** (or both are IFC). Differences under 5 mm between shapes in snapshots (20 mm when they come from different add-in versions) are not shown.
- Reviewed ticks are kept in your browser only, colleagues do not see them.
- Comparing a snapshot with an IFC file compares data, added and deleted elements only.
- CAD links and imports are not compared, only Revit model elements.
- Clash needs 3D shapes: a snapshot taken with 3D shapes off finds far too many.
- No automatic snapshot: one is taken only when you press **Snapshot**. No batch or command-line mode.
- Windows only for the add-in; Chrome or Edge only for the web app. One Revit session at a time holds the connection (port 48591).

**Not yet verified in real Revit:** the new viewing direction of Jump in every Revit version, Jump from Team view, rotation of models with another project north, host and links together in Revit 2025 and older, older cloud versions from Version history, and UniqueId stability across cloud versions.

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

Two parts: the web app (open source, this repository) and the Revit add-in (closed source, in the download). The add-in is a small loader plus a core that can be replaced while Revit is open.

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

The web app is plain ES modules with no build step and works offline. Everything except Jump, Colorize and Snapshots works without the add-in. The add-in answers only the Model Compare page on your own PC; a copy of the page opened from disk (`ModelCompare.html`) asks once for the connection code shown in **Bridge Status**.

## Documentation
- Step by step, with pictures: [English](docs/GUIDE.md) · [Tiếng Việt](docs/HUONG_DAN.md) (also as PDF: [English](docs/ModelCompare_UserGuide.pdf) · [Tiếng Việt](docs/ModelCompare_HuongDan.pdf))
- Every feature in detail: [English](docs/GUIDE_DETAILS.md) · [Tiếng Việt](docs/HUONG_DAN_CHI_TIET.md)
- What is new: [docs/CHANGELOG.md](docs/CHANGELOG.md)

## Tests
`for f in tests/*.test.mjs; do node --test $f; done`, see [tests/README.md](tests/README.md).

## Feedback and contributing
Found a bug or want a feature? [Open an issue](../../issues/new/choose) (the template asks for the tool version, Revit version and a screenshot). Pull requests are welcome for the web app. The add-in source is not public, but add-in bugs can be reported as issues too.

## License
Web app: **MIT**, see [LICENSE](LICENSE). Copyright (c) 2026 Khai Nguyen Sy. Bundled libraries keep their own licenses, all listed in [docs/THIRD_PARTY_LICENSES.md](docs/THIRD_PARTY_LICENSES.md). Revit add-in (release downloads only): **EULA**, see `EULA.txt` in the release.

Autodesk and Revit are trademarks of Autodesk, Inc. Model Compare is not made or endorsed by Autodesk.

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
