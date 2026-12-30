# Model Compare: detailed guide

For version 1.7.0 (Revit shows add-in 2.14.7). What is new: [CHANGELOG.md](CHANGELOG.md).

First time? Start with the [step-by-step guide with pictures](GUIDE.md).

## Install
1. First time: close Revit. Later updates usually do not need that: run the installer with Revit open, then click **Add-Ins > Model Compare > Reload** (the installer says when Revit must be closed). **Reload** can also go back to the version before.
2. Right-click the downloaded zip, **Extract All**, then double-click **Install-ModelCompare.bat** in the new folder. It copies the ready-built add-in for every installed Revit from 2020 to 2027 (including 2026.5). No admin rights and no .NET SDK needed. In Revit 2020-2022 a linked element cannot be selected, so the Jump draws a temporary red box around it instead (removed by the next Jump or Clear Colors).
3. Open Revit and choose **Always Load** if asked.

## Daily use
1. Export IFC from Revit for the old and the new version with **the same export settings** (same Coordinate Base). Ticking *Store the IFC GUID in an element parameter after export* is recommended.
2. In Revit: **Add-Ins > Model Compare > Model Compare** (opens http://localhost:48591/app).
   Without Revit, extract `Install-ModelCompare.zip` and double-click **data\web\ModelCompare.html**: compare works, Jump does not.
3. Choose file A (old) and B (new), click **Compare**. A ~350 MB file takes about 30–60 s.
4. Click a change in the list: the web puts a Section Box around it, the new shape solid, the old one see-through red, everything else faint. **Show whole model** or Esc goes back; untick **Box** below the list to switch the box off.
5. Click **Jump to Revit** (key J). Revit opens view `Model_Compare_SectionBox`, sets the same Section Box as the web (the box shown on the web if it is on, otherwise the element plus the padding) and selects the element. Needs add-in 2.3.1 or newer.
   From add-in 2.14.0 Revit also turns to the viewing direction of the web (not in a locked view). Revit has no perspective and shows all visible links, so the picture is alike, not identical.
   The first Jump in a session indexes the model (a few seconds). Linked models are only indexed if an element is not found in the host model.

## Where the buttons are
Buttons that are used less often are inside menus. A menu closes with Esc or a click outside.
- **Top row:** Compare / View / Clash, the files A and B, **Compare** (the arrow **▾** next to it has the Tolerance and **Several IFC files...**), **Snapshots**, **Jump to Revit**.
- **Revit ▾:** connection status, Colorize Revit, Clear colours. **Export ▾:** Excel report, PDF report. **Gear button (⚙):** Settings, Help and shortcuts (key ?), Panel layout, Focus (H), show / hide the panels, light / dark theme.
- **List:** click a counter to see only that kind of change, click it again to see all. Ctrl+Click adds or removes one kind. **Filter ▾** opens the tree of models, disciplines, categories, types and levels.
- **Above the 3D view:** **3D view ▾** (3D, top, front, right, fit selection), Fit, Measure, **Detail**, **Cut ▾**, **Display ▾** (old position, unchanged elements, colours), **Views ▾**, undo / redo.

## Compare Revit versions with snapshots (no IFC export)

A snapshot is a small file (`.mcsnap.json.gz`) that the add-in writes from the model open in Revit: every model element with its level, position box, volume / area and parameters.

1. With the model open in Revit, click **Snapshots > Take snapshot now** on the web page (optionally type a note first). If the model has links, choose what to include and click **Start snapshot**. The snapshot runs in the background with progress and a **Cancel** button. The **Snapshot** button on the Add-Ins tab in Revit does the same. Nothing is saved automatically: only when you click. Files go to `Documents\Model Compare\Snapshots\<model name>`. To use another folder (for example a shared OneDrive folder) edit `%APPDATA%\ModelCompare\settings.json`: `{ "snapshotDir": "D:\\Snapshots", "keep": 50, "includeMesh": true, "maxTriangles": 4000, "includeLinks": true }`.
2. In the web app click **Snapshots**. Choose the project (left), the model (middle), then click **A** on the older version and **B** on the newer one, or click **Latest vs previous**. Click **Compare**. To compare more, choose **Several models** or **All (whole project)** at the top: every model is compared only with its own older version, and the results start with a table of changes per model. A and B are always versions of the same model. Search, sort, rename, notes and delete are in the same dialog; **Open folder...** reads a snapshot folder without Revit. Since add-in 2.8.0 files go to `Documents\Model Compare\Snapshots\<project>\<model>`. You can also drop snapshot files on the A / B boxes.
   If A is newer than B, the page warns you: click **Swap A and B**. After you close the page, **Open the last one again** on the empty page opens your last snapshots with one click (not for IFC files).
3. The lists, filters, cuts, issues and reports work as with IFC. **Jump to Revit** opens the Section Box around the exact element (found by its Revit UniqueId).

Notes:
- **Grid names** (for example E-2) show in Locations, Clash and the reports. Take a new snapshot first: snapshots from before add-in 2.14.5 have no grids.
- **Undo / redo** in the 3D view: Ctrl+Z, Ctrl+Y (or Ctrl+Shift+Z) or the ↶ ↷ buttons, up to 10 steps per model: cuts, Section Box, hide / isolate / ghost / colours, the Model tree, filters and the selection (not the camera).
- **Detail** (above the 3D view, in Compare, View and Clash): Coarse, Medium or Fine. Lighter shapes make a heavy model turn more smoothly. Compare, Clash and Jump results do not change. Use Fine to measure. Medium and Coarse are simplified from Fine, not Revit's own levels.
- The 3D view shows a simplified shape of each element (a coarse mesh from Revit). Elements with more than 4000 triangles, or when `includeMesh` is false, are drawn as boxes. Details are in Revit. Very large snapshots (hundreds of MB) open with a progress bar; when a model has more triangles than the graphics card draws smoothly (about 8 million), its meshes are simplified step by step with their shape kept, never replaced by boxes. Selected or isolated elements, and what is inside a Section Box (up to 3,000 elements), are shown in full detail, and Clash uses the full-detail shapes.
- Linked Revit models that are loaded are included (set `"includeLinks": false` to leave them out). A link whose file version did not change since an earlier snapshot is taken over from that snapshot after a check of about 120 elements (`"reuseLinks": false` reads everything again); the open model is always read in full. Volume and area come from Revit's computed parameters, or from the element's solids when the category has none.
- To compare against an older version of a cloud model: in Revit open Version history, open the older version (it opens detached), click **Take snapshot now** on the web page (or **Snapshot** in Revit), then close it. Revit cannot do this step for you.
- Geometry changes are detected from the position box, from volume / area, and, when those are the same, from the shape itself, so an opening moved inside a wall is found (list: *shape changed*). Both versions need **3D shapes** for that: an element scanned as a box is compared by its box, volume and area only. Shapes in a snapshot are exact to a few mm: a difference under 5 mm (20 mm when the two snapshots come from different add-in versions) is not shown.
- **Replaced** = deleted and drawn again in the same place: Revit gives such an element a new id, so it used to be listed as one Deleted and one Added. The old ElementId is in Details. Only elements of the same category and model, with nearly the same box and shape, are paired.
- A snapshot can be compared with an IFC file, but only data changes, added and deleted elements are found.

## Team view: see every discipline together (add-in 2.11.0)
Each person takes snapshots of **their own** model into one shared folder; nobody needs a link to the others' files.
1. **Shared folder.** Everyone sets `snapshotDir` in `%APPDATA%\ModelCompare\settings.json` to the same synced OneDrive / SharePoint folder (for example `D:\\Company\\Project\\Snapshots`). Without Revit, **Snapshots > Open folder...** reads the same folder.
2. **Take snapshots** as usual (*Take snapshot now* on the web page, or **Snapshot** in Revit). Each model goes into its own sub-folder and every snapshot is a new file, so nobody overwrites anybody. The project and the model are told apart by the project and model information inside Revit.
3. **Snapshots > pick the project > Team view.** Tick the models to show (every linked model inside a snapshot has its own row; what is not ticked is not loaded) and click **Open n together**. The latest snapshot of each model opens in View as one picture; the Model tree has one entry per model. The model open in Revit is first, and **Jump to Revit** works from it. For an element of another model, Revit places the Section Box at its position (the element itself is not in your Revit model).
4. When a colleague saves a newer snapshot, **Snapshots** shows *(n new)* and the model is marked *New*. Open the Team view again to get it.
5. **Coordinates.** Models are lined up by their shared coordinates (needs snapshots from add-in 2.11.0 or newer). Acquire or publish coordinates in Revit so every model uses the same shared coordinates and the same project north. A model without that information is drawn at its own origin and the web says so; a model with another project north is shifted and turned into place.

## View mode (one model, no compare)
- Click **View** at the top left (next to **Compare**), then **Open IFC** (or drag & drop an .ifc file). The model is shown in its own colours.
- **Filter ▾** in the left panel: a visibility tree like Dalux: Model (host and each link) > Discipline > Category > Type, plus Levels. Click the eye on any row to show or hide it; toggles stack, so you can show e.g. Pipes + Pipe Fittings + Ducts together. **Only** shows just that row, **All / None / Reset**, search, "Off: hidden" or "Off: ghost", and named **presets**. The choice is remembered per model. **Rooms and helper lines** start hidden. The **Filters** tab works as in Compare mode.
- Click an element in 3D or in the list: the right panel shows its ElementId, GlobalId, type, storey, size and all property sets.
- **Jump to Revit** (or key J) opens it in Revit. Tick **Auto jump** (bottom left) and every click jumps to Revit straight away.
- Cut, Section Box, storey plan cut, Hide / Isolate, Measure and saved views all work. Click **Compare** to go back.

## Tick the changes you have reviewed
- Compare: every change has a tick box. Below the list you see how many are reviewed. **✓ and next** (key R) ticks the selected change and goes to the next one that is not ticked; **Skip** goes there without ticking. Select several changes and tick one of them to tick them all.
- **Hide done** leaves the ticked changes out of the list. They stay in 3D.
- The ticks are kept in this browser on this computer, they are not shared with colleagues. Open the same comparison again and they are still there, for one model and for the whole project. When an element changes once more in a later version, it is a new change without a tick. The Excel report has a column *Reviewed*.

## Unload a model to make the page lighter
- **Models ▾** above the list (Compare, View, Team view) shows every open model. **Unload** takes its 3D shapes out of the memory; the model stays in the list with its elements, parameters, changes and issues. **Reload** brings it back, without Revit or the file.
- Click an element of an unloaded model: you see its outline and a Reload button. Jump to Revit still works.
- Clash has **Unload** under every model. Its clashes stay in the list. **Run clash tests** reloads the models it needs first.
- The shapes wait on this computer's disk until you close or refresh the page. After that, open the model again as usual.

## Clash check between disciplines (Clash page)
- Click **Clash** at the top left of the app. Clash opens in the same window: models loaded in Compare / View stay loaded, and **Add the N open models, each to its discipline** puts every open model on its own line. To choose one by one, click **＋** on a discipline. The discipline is taken from the model name; change it with the list next to the name, the choice is remembered.
- The left panel has one line per discipline: **ARC**, **CST** (structure / civil), **MEP**. Click **＋** on the right line, then **Add IFC file(s)** or an open model (or drop the file on that line). A line can hold several files (e.g. MEP split into electrical and plumbing). All files must be exported with the same Coordinate Base.
- After a run the overview comes first: all clashes in 3D and a table with groups and clashes by **Models**, **Level** or **Type**. Click a row to filter the list and 3D, click it again or **Clear** to take the filter off.
- Sample project to try: `examples/Substation/` (ARC, CST, MEP and MEP_rev2 with 4 clashes fixed).
- **Clash tests**: ready-made tests, edit them freely (kept in the browser):
  - MEP × CST, Hard, tolerance 10 mm.
  - MEP × ARC, Hard, 25 mm, ceilings (IFCCOVERING) ignored.
  - ARC × CST, Hard, 50 mm (off by default: walls against slabs give a lot of noise).
  - Clearance tests find items closer than X mm (e.g. duct to beam).
  - Tolerance = overlaps smaller than this are ignored. Elements that only touch never count. Rooms, spaces, openings and terrain are always ignored, in IFC files and in Revit snapshots.
  - The ignore box takes IFC classes (IFCCOVERING) and Revit categories (Ceilings, Cable Trays), separated by commas.
- **Run clash tests**. Pipes, ducts and cable trays through walls or slabs are typed **Penetration** (they may need a sleeve or opening, not a redesign).
- The list is grouped: one group = one element of the first discipline and everything it hits, sorted by storey and grid. Filter by status, type, test, storey or text.
- Click a group: the 3D view cuts a Section Box around it, Item 1 red, Item 2 green (see-through). **Jump to Revit** (key J) selects both elements in Revit and uses the same Section Box. Drag the orange handles to push or pull a side, ✥ to move the box, and ⟲ or **Reset box** to go back to the original clash box.
- **Same model in two files:** when both disciplines hold the same linked model (snapshots taken with their links), it is counted once and a message says in which discipline. To test two disciplines cleanly, take each snapshot without the links of the other. A snapshot without 3D shapes borrows them from another open snapshot of the same model, otherwise its elements are boxes.
- In Details, set the status (New / Active / Approved / Resolved) and the discipline that has to solve it. They are kept between runs, in this browser. For a text, a person or a deadline click **+ New issue**.
- Several groups at once: hold Ctrl or Shift and click them, then choose the status in Details. Run again after the models are updated: a clash found again becomes Active, a clash that is gone becomes **Resolved** automatically. The numbers of the groups stay the same.
- **Export ▾ > Excel report** and **PDF report** (one block per group with a 3D picture) use the clashes shown in the list.
- Keys: N / P next / previous group, F fit clash, J jump.

## Team issues (shared through OneDrive / SharePoint, Dalux-style)
- Make one folder for the project's issues in SharePoint or OneDrive, for example `ModelCompare_Comments/<Project>`, share it with the team (Edit rights), and let each person **Sync** it.
- Open the **Issues** tab (left) and click **Choose shared folder**, then pick that synced folder. Chrome / Edge remember it; after a browser restart click **Allow access** once.
- **+ New issue** (Issues tab, the element's Details panel, or a clash group): title, **Created by** (your name, remembered), **Responsible** (who has to fix it), Deadline, Notify, description, and a screenshot of the current view. The camera and cut are saved too.
- Each issue has a number (#1, #2...), status **Active / Resolved / Closed**, an **Activity** log (who created it, status / responsible / deadline changes, who was notified, comments) and a comment box. **3D** tab or **Show in 3D** goes back to the saved view; **Jump to Revit** works from there. **✉ E-mail** opens Outlook with a summary (the tool cannot send e-mail itself).
- **Jump to Revit from an issue** uses the box and direction saved with the issue, whatever is open on the page. If the element or clash no longer exists, Revit still opens the saved box.
- The blue line in an issue says who has to act now: the responsible person fixes it and clicks **Mark resolved**, then the person who created it clicks **Approve** (closed) or **Reject** with a reason (active again). Names are typed, not signed in, so the buttons are not locked to one person.
- Dates are always day/month/year. Type them (`2/5/2026`) or use the calendar button.
- **☰ Table**: all issues with No., Title, Created, Deadline, Status, Created by, Responsible, Location. Click a column to sort. Filters: status, responsible, created by, deadline (overdue / next 7 days / none), search, **Mine**.
- Issues are tied to the IFC GlobalId (clash issues to the clash group), so they stay on the element in the next IFC export and the next clash run. Elements with issues show 💬 in the list and in 3D.
- Each issue version or comment is its own small file in `<folder>/comments/`; nobody edits another person's file, so OneDrive never makes conflict copies. Changes from others appear after OneDrive syncs (seconds to minutes); the page reads the folder every 30 s, or click ⟳.
- Without a folder, issues stay in this browser and are copied into the folder when you choose one. **Export / Import** moves them by a .json file. Excel reports have an **Issues** sheet; PDF reports list issues per element / clash.
- The folder is remembered per address: the single file `ModelCompare.html`, and http://localhost:48591 each ask for it once.

## Cutting the model (Dalux-style)
- **Click an element**: a green dot marks the point and a small menu opens with **Hide ▾**, **Isolate ▾** and **Cut ▾**.
  - Hide / Isolate: this element (or the selection), same type, same category or same storey. While one element (or the selection) is shown alone, earlier cuts are off; Show all or Ctrl+Z brings them back.
  - Cut: **Add cut** (parallel to the clicked face), **Box cut** (Section Box around the element), **Ignore category** or **Ignore file** (those elements are never cut).
- **Cut ▾ > Cut by face** on the toolbar: click any face to cut there. No limit on the number of cuts.
- The cut edges are outlined in yellow. A round **✂ button** sits on each cut: drag it to move the cut, click it for Flip side, Rotate, Select elements inside, Send cut to Revit, Turn off and Delete.
- **Ctrl + mouse wheel** moves the active cut (add Shift for small steps).
- **Remove cut** (bottom right) removes every cut, the Section Box and the ignore list.
- **Cut ▾ > Cuts and Section Box** opens the list of cuts (type an exact position in mm, turn cuts on/off), the Section Box sliders, the ignore list, **Select inside** and **Send cut to Revit**. Revit boxes only rotate about the vertical axis, so tilted cuts are sent as the box that bounds them.
- **Views ▾**: save and reopen camera + cuts + Section Box + filters (stored in this browser).

## Section Box handles
- Every side of the Section Box has an orange round handle: drag it to push or pull that side. ✥ at the corner moves the whole box, ↻ turns it (snaps to 0° / 90°).
- Choosing a storey in the **All storeys** list makes a plan cut just under the floor slab of the next storey, like Dalux: everything above is cut away, the storey and everything below stay visible. Click **Remove cut** to see everything again.

## Change locations and PDF report (Locations tab)
- Changed elements that are close together (same storey, within 1 / 3 / 5 / 10 m) are grouped into locations L01, L02, ...
- Click a location (or ◀ ▶) to put a Section Box around it and select its elements. **Jump to Revit** does the same in Revit.
- **Export ▾ > PDF report**: a summary page plus one page per location with a 3D picture, a plan picture and the list of changed elements. The file goes to your Downloads folder.

## Filters (left panel, Filters tab)
- **Rule filters**: `parameter  operator  value` rules (=, ≠, contains, >, <, empty, ...), combined with AND / OR. Each filter can **Show only**, **Hide**, **Make transparent** or **Colour** the matching elements. Example: `Category` `=` `Doors`. Parameter names and values are suggested. Filters are saved in the browser and run top to bottom. Every project has the whole list and remembers which filters are on.
- **Show / hide by value**: tick boxes for Storey, IFC class, Type and Material (numbers: all elements · changed).
- **Right-click** an element in 3D or in the list: Hide, Show only, Hide/Show only the same type, Hide the same class, Select all of the type, Section Box around it, Jump. **Show all** resets everything.
- Filters apply to the 3D view, the list, Select inside, box select and the Excel export.

## Keys and tips
- ↓/↑ or N/P: next/previous element. Tick **Auto jump** to make Revit follow.
- Ctrl+Click: multi-select. Shift+Click in the list: select a range. **Shift+drag** in 3D: box select (add Ctrl to add to the selection).
- F: zoom to selection. Esc: clear the selection and see the whole model. **?**: short help with all keys.
- **Measure** (above the 3D view): click it, click the start point (blue ring), then the end point (red ring). Corners and edges catch the mouse. Click on to measure more. Esc stops and the measurements stay, Enter measures again. To remove one, hold the mouse on its length and click ✕; **Remove measurements** removes all.
- **Summary** (tab on the right): changes counted by kind and storey.
- Search works without accents.
- **Revit ▾ > Colorize Revit** colours changed elements in the SG view (green added, orange geometry, purple parameters). **Clear colours** removes them.
- **Export ▾ > Excel report**: summary, list of changes (GUID, ElementId, **What changed**, offsets) and parameter details A/B.
- **⚙ > Settings**: **Not counted as a change**: click **+ Add parameter**, open a group (Walls, Pipe Fittings...) or search, and tick the parameters that Compare should skip; ✕ on a tag compares it again (the **Ignore...** button in the Changes list proposes some; own rules are under **Advanced**), Section Box padding, colour on every Jump.

## How elements are found in Revit
1. By IFC GUID (IfcGUID parameter or the GUID Revit computes on export), in the open model and then in loaded links.
2. By ElementId (IFC Tag), only when the position agrees.
3. Otherwise (for example a deleted element) the Section Box is placed from the IFC coordinates. The coordinates are calibrated automatically from ~40 unchanged elements, so Shared, Survey and Internal exports all work.

Each Jump result is shown in the Details panel. Add-in log: `ModelCompareBridge.log`; **Bridge Status** shows where it is.

## Folder layout
The download `Install-ModelCompare.zip` has `Install-ModelCompare.bat` and the folder `data`. The installer copies the web app to `%LOCALAPPDATA%\ModelCompare\app` and the add-in to `%APPDATA%\Autodesk\Revit\Addins\<year>`; the download can be deleted afterwards. `ModelCompare_<version>.zip` is only for Check for Updates. It holds:
- `index.html`, `web-ifc-assets/`: web app (works offline).
- `ModelCompare.html`: the same web app in one file. Double-click to open in Chrome or Edge; it can be sent to anyone. Jump to Revit works when the add-in is installed and Revit is open: open **Revit ▾**, click the status line **Revit: enter code** once and type the connection code from **Add-Ins > Model Compare > Bridge Status**.
- `prebuilt/`: ready-built, closed-source Revit add-in. See the repository README and [TECHNICAL.md](TECHNICAL.md).
