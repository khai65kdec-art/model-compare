# Changelog

Versions follow [Semantic Versioning](https://semver.org/). Each release is tagged on GitHub (`vX.Y.Z`).

## [1.9.8] - short snapshots, lighter 3D (add-in 2.14.17)
**Snapshots**
- **From the second snapshot after opening a model on, only what changed in the open model is read again.** Elements that depend on a changed one are read too: its type, level, material, host, parts, insulation, duct, pipe or electrical system. So are rooms, spaces and areas. The rest is taken from the last snapshot.
- **It checks before it trusts.** Every element that is taken over gets a quick look, and about 120 are read in full and compared. If anything does not fit, everything is read again, and the message says why.
- **Everything is read** by the first snapshot after opening the model, restarting Revit or Reload, and by the first one after Sync or Reload Latest. Also when units, project parameters, levels, grids, the base point, worksets or duct, pipe, electrical or reinforcement settings changed. In Revit 2020 every snapshot reads everything.
- **Read everything again**: a new button when you take a snapshot. It also reads the links again. To switch short snapshots off: `"reuseHost": false` in settings.json.
- **No more standing still at 0 %.** On one PC Revit stayed usable but did not tell the add-in that it was idle, so nothing was read. The add-in now notices this within a second and asks Revit in a second way. When Revit is busy for more than 10 seconds, the page says so and what to do.
- **Cancel no longer waits for Revit.** Only an element that is just being read is finished first.
- Elements made of thousands of small bars (welded mesh, fences) are read faster, with the same values and shapes.
- An update of the add-in no longer means that unchanged links are read again each time. The first snapshot after installing this version still reads everything once.
- After a snapshot its data no longer stays in the memory of Revit.

**3D in the web page**
- **Turning a big model is lighter.** Solid elements are drawn once per frame instead of twice. In a model of more than 20,000 elements, elements smaller than 3 pixels are left out while you turn it and are back the moment you let go of the mouse. To switch that off: in the browser console, `localStorage.setItem('mc.skipSmall', '0')`.
- **A selected element is always drawn in full detail**, also when there is little room or another one is still loading.
- The original shapes of an open snapshot wait on this computer's disk and are read back when needed. Nothing is simplified by this. To keep them in memory: `localStorage.setItem('mc.rawOnDisk', '0')`.
- Unload or Reload while the edge lines are being drawn no longer gives an error.
- Dark theme: Compare and View are no longer red in Clash.

**Add-in**
- **Check for Updates no longer holds Revit up** on a slow or blocked network (before: up to 15 seconds).
- Bridge Status and the update messages show where the log file really is. The log says where the time of a snapshot goes.

## [1.9.2] - updates without PowerShell (add-in 2.14.11)
- **Check for Updates no longer uses PowerShell.** The add-in copies the new files itself, with Revit open or while Revit closes. No script and no other program is started. The download is still checked with SHA-256, and the version you have is still backed up and put back when something fails.
- The message "update ready" is shown by Revit itself, not through PowerShell.
- The script that earlier versions left in `%LOCALAPPDATA%\ModelCompare` is removed.
- **Start-WebApp.bat is gone** (it ran PowerShell). To use Model Compare without Revit, open `ModelCompare.html`, now part of the download: `data\web\ModelCompare.html`. The old PowerShell installer in `ModelCompare_X.Y.Z.zip` is gone too; use `Install-ModelCompare.zip`. Copies of both from earlier versions are removed.
- Installer: on a PC with Revit 2020 to 2024, a zip marked by Windows as downloaded closed the window without a word. It now explains how to unblock it, as intended.
- The empty page no longer shows a small red ring in the middle of the 3D view. It was a point of Measure that was drawn before Measure was used; it did not affect models or measurements.
- The update from 1.9.1 or older to this version is still done by the old version, so it uses PowerShell one last time. To avoid that, run Install-ModelCompare.bat from the download.

## [1.9.1] - cuts step aside while one element is shown alone (add-in 2.14.10)
- **Isolate one element (or the selected ones): your cuts and the Section Box are off** while it is shown alone, with their handles and Remove cut. They come back with Show all or Ctrl+Z. A cut you add meanwhile works as usual. Isolate by type, category or storey keeps the cuts.
- Isolate in the small menu on an element without a 3D shape of its own (curtain wall, railing) shows its parts, as the right-click menu does.

## [1.9.0] - measure from point to point, Detail in Clash, parameters in groups (add-in 2.14.9)
- Settings > **Not counted as a change**: the parameters are in groups, one for each kind of element (Walls, Pipe Fittings...). Click a group to open it. Search looks in all groups.
- **Clash has Detail: Coarse / Medium / Fine too**, the same choice as in Compare and View. Only the picture gets lighter: clashes are calculated with the full shapes, and the two items of the chosen clash are always drawn at Fine.
- **Measure shows its points.** A blue ring marks the start, a red ring the end, a green line with the length joins them. They keep their size at any zoom and are never hidden by the model. Before, the points were 12 cm balls that could not be seen on a whole building, and the line could be covered by the model.
- The length follows the mouse before the second click. Corners and edges catch the mouse, also on a cut surface; a click on a cut now measures on the cut, not behind it.
- Any number of measurements stay after Esc. Hold the mouse on a length and click the cross to remove one, or use **Remove measurements**. Ctrl+Z removes the last one, Enter measures again.
- The picture guides (EN, VI, PDF) have a new part: measure a distance.

## [1.8.0] - choose what to open in Team view (add-in 2.14.8)
- **Team view: choose the models before opening.** The list has a row for every model, also for each linked model inside one snapshot, with **All** and **None**. What is not ticked is not loaded into the page. A model that is in several snapshots has one row.
- The picture guides (EN, VI, PDF) have a new part: see several models together.

## [1.7.0] - stairs keep their shape, pick parameters from a list (add-in 2.14.7)
- The **⋯** button in the header is now a gear. The menu behind it is the same.
- Settings > **Not counted as a change**: pick the parameters that Compare skips from a list with search, instead of typing names. Saved rules keep working and are under **Advanced**.
- On screens narrower than 1500 px the header buttons no longer move a few pixels between Compare and Clash.
- Stairs and other thin parts keep their shape in very large models. They could look like a twisted ramp; the snapshot itself was right. Elements inside a Section Box are drawn in full. The first opening of an old snapshot takes a little longer once.

## [1.6.0] - more reliable Compare and Clash, easier first use (add-in 2.14.6)
Found by testing architecture, structure and MEP models, by a code review, and by someone who used the app for the first time.

*2.14.6, wrong results*
- The point of a clash is where the two surfaces cross. It was the middle of the triangles that touch: metres away for a long duct. The yellow dot, X / Y / Z, the Location and Excel use it.
- Compare, then View with other models, then Compare again: the comparison is as you left it. It compared the old file with the model of View.
- A Section Box is not carried over to other models, where it left the 3D view empty.
*2.14.6, Compare*
- "Open the last one again" on the empty page. A warning, and Swap A and B, when A is newer than B.
- The counters work as filters: click = only this kind, click again = all, Ctrl + click = one more or less.
- Details marks the row that changed and says when only the shape differs. Rooms say that they are not drawn in 3D.
- Excel has the column "What changed". Reports carry the names of the models, not of the files, and the page says where they are saved.
- A change ticked in one model is ticked in the whole project too. Earlier ticks still count.
- Search and filters work without accents. Rule filters know Category and IFC class, and say so when a name does not exist.
- "Noise" is now "Ignore...", "Helpers" is "Rooms and helper lines", and names of parameters to ignore need no regular expression.
- Show whole model and Esc bring back the whole model, not a view from inside it.
*2.14.6, Clash*
- Several groups at once: Ctrl + click, Shift + click or Ctrl + A, then a status or a discipline for all.
- Dimmed ceilings and slabs no longer hide the clash. The first picture in the PDF is no longer empty.
- Group numbers stay the same after another run or when a model is removed. Removing a model asks first.
- "Not tested yet" instead of "No clashes found" when nothing was tested. The Excel list of a filtered view says so.
*2.14.6, issues, help, small windows*
- A comment sent with Ctrl + Enter shows at once. Issues lists what is not closed, and the number on the tab counts the same.
- Help (key ?) in Compare, View and Clash. A hidden panel leaves a tab at the edge to bring it back.
- Buttons, the colour key and Snapshots fit in a window 1100 px wide. Messages no longer cover Compare.

*Compare*
- Texts that look like numbers are compared as texts: Host Id 2345678 / 2345679, Mark 001 / 1, 1.10 / 1.1 were "unchanged". Rounding of measured values is still no change.
- Changed rooms are in the list. The counter, the review bar and Excel say how many changes a filter or the visibility tree hides.
- One of several placements of the same link removed: only its elements are deleted, not those of another placement.
- An element that became longer, higher or turned in the same place is no longer shown as moved. A moved element is boxed with its old and its new place.
- A message when 3D shapes are in one snapshot only, or an element is too large to compare its shape.
- IFC: another storey is a change. Families flipped by hand or facing are found (both snapshots by add-in 2.14.3 or later).
- Several IFC files: Tower_1 is not paired with Tower_2.
*Clash*
- The open model is placed by its shared coordinates, moved and turned; a warning when it has none.
- Jump to Revit finds the place from elements of every model, not mostly of the largest one, so any of them can be open in Revit.
- Clearance reports touching pairs as well (0 mm or a negative distance). The depth of a bend or an L-shape is measured on the shapes, not on their boxes.
*View, issues, filters*
- Another file opened in View takes the earlier model out of the 3D view.
- Level cuts are under the slab of the next storey and are not pulled down by piles, pits or terrain.
- "Show only this" on a curtain wall shows its panels and mullions. Opening an issue shows its element although a filter hides it; an issue of an element that is gone opens in Details.
- "Reset all filters" also switches off rule filters and the visibility tree. The filter "=" compares a whole value: 200 mm Brick is not 200 mm Concrete. The visibility tree remembers what is switched off by kind.
- A message no longer covers the button Remove cut.
- Panels saved on a wide screen leave room for the 3D view on a small one.
*IFC*
- Grid names in files in feet and other units, and on curved grid lines. Elements inside a room have the storey of the room. Rooms are read (not drawn unless switched on). A text value "T" or "F" stays as it is. A file cut off after a ";" is refused.
*Reports*
- PDF: Vietnamese and other accented names (Noto Sans, OFL). At most 300 locations. Excel names keep to the file they come from.
*2.14.5*
- Snapshots carry the grids, so Locations, Clash and the reports say "E-2" as with an IFC file. Older snapshots open and compare as before, without grid names.
- A linked file placed on several floors: its elements are listed under the level of the open model at that height, not all under the one level of the link. Links placed once keep their own level names. Needs a new snapshot.
- A building that is not parallel to the axes of its file: sizes in Details, the Section Box and the one sent to Revit are measured along the building. Nothing changes for a building along the axes. Not yet: the Section Box in Clash, and Offset in Details, which stays along the axes.
- Walls and floors of a structural model are Structure in the visibility tree, in the colours and in Clash. Other models stay as they are, and so does a wall marked as not structural.
- A rule filter is only on in the project where it was switched on. All filters stay in the list. IFC files count as one project.
- IFC: a layer set with a name also shows its layers and their thickness (Material layers), so a changed thickness is found.
*Add-in (Reload is enough, the shell is unchanged)*
- A settings file that cannot be read is reported, in Revit and in the Snapshots window; it was replaced by the defaults without a word.
- After an update, Revit versions or a web page that did not get it are named.

## [1.5.0] - more accurate Compare, reviewed ticks, Unload, simpler download (add-in 2.14.2)
- Compare finds openings that moved inside a wall or floor (both snapshots need 3D shapes), and shows an element drawn again in the same place as one change, Replaced.
- Tick the changes you have reviewed (key R); counter, next one, Hide.
- Compare one model, several models or the whole project; a clicked change gets a Section Box.
- Unload a model you do not need now, Reload brings it back.
- Clash: every open model on its own discipline, overview by models, level and type; no more false clashes in turned buildings.
- An issue made in Clash opens in View and Compare (it was an empty screen and a slow computer).
- An unloaded link is left out of a snapshot instead of being shown as deleted; Jump warns when the open model is not the one of the web page.
- Jump to Revit looks from the same side as the web, also from an issue.
- Show in Web always boxes the element you picked, not an old or much larger Section Box.
- Section Box arrows and cuts always follow the mouse.
- Clash: a model that is in both files is counted once, no more thousands of false clashes.
- Issues: who created it, who fixes it, Approve / Reject, dates as day/month/year.
- Project window (Settings > Project): models, people and activity.
- Compact screen, and detail level Coarse / Medium / Fine for heavy models.
- Compare: snapshots with different models ticked no longer show a whole building as deleted.
- Simpler download: `Install-ModelCompare.zip` has one file to double-click, `Install-ModelCompare.bat`, and one folder `data`.

Updating from 1.4.0: Revit can stay open. Refresh the page in the browser afterwards.

**Compare misses less, and reviewed ticks (add-in number 2.14.2, C# as in 2.14.1)**
- An opening moved inside a wall, floor or any other element keeps its box, area and volume, and was shown as unchanged. Compare now measures the shapes themselves when everything else is the same (snapshots with 3D shapes, and IFC). The way a surface is cut into triangles does not matter.
- New status **Replaced**: an element deleted and drawn again in the same place (new GUID) is one change with its old and new values, not one Deleted and one Added. In the list, 3D, table by model, Locations, Excel and PDF. Colorize Revit colours it like a changed geometry.
- A tick box per change, a counter, **✓ and next** (key R), **Next ☐** and **Hide**; column *Reviewed* in Excel. Kept in the browser.

**Fixes from a review and a test round (add-in 2.14.1)**
*Issues*
- An issue made in Clash and opened in View or Compare gave an empty 3D view and kept the page drawing an error 60 times a second. Clash and Compare / View write the camera in different ways; both are read everywhere now, also for issues that exist already. Issues made in View or Compare can be opened in Clash.
- When nothing of an issue is in the open model the view stays as it is and the page says which model to open. When its element moved, the page goes to the element.
- Issues are kept in the browser's database instead of its small storage, so many pictures fit; a failed save is said loudly. Damaged records are left out, a file cannot run a script.
- A field changed and changed back is saved. A deleted issue in an imported file is mentioned.
*Clash*
- Depth is measured along the element's own directions too, so touching elements of a turned building are no clash any more.
- A clash is called resolved only when both of its models are loaded and the test still looks for it.
- Statuses are in the browser's database. Two tests of the same pair keep separate statuses. A crash of the calculation is reported. Negative tolerances are refused. The same file added twice is said.
*Compare, snapshots, page*
- A damaged snapshot no longer leaves the earlier file in its place. A damaged or incomplete IFC file gets a clear message.
- In a turned link, an old scan without 3D shapes is compared by the box in its own directions.
- A filter on Status no longer breaks the page after a reload. An invalid pattern in Settings is refused.
- The 3D view is drawn again after a change of the window size. Delete buttons in Snapshots are not cut off. Dark colours of the box buttons.
- Scan times are on the clock of this computer everywhere. File names of exports use local time. Excel: Summary, Changes, Parameter details.
- Two files with no element in common are pointed out.
- A snapshot that was cut off is refused wherever the cut is. Delete / Keep in Snapshots stay in sight in a narrow window. The Excel date is day/month/year.
*Add-in 2.14.1 (Reload is enough, the shell is unchanged)*
- An unloaded link is left out of the snapshot, with a message, instead of being saved empty.
- Names and notes (catalog.json) are replaced in one step with a .bak, and never overwritten when they could not be read.
- Jump checks that the open model is the one of the web page and warns when the place may be wrong. A failed change in Revit is reported. A section view of another user is not touched, you get your own.
- A snapshot folder that ends with a backslash works. The list of snapshots opens only files that changed.

**Unload / Reload a model**
- **Models ▾** above the list (Compare, View, Team view) lists every open model with **Unload**. An unloaded model stays in the list with its elements, parameters, changes and issues, but its 3D shapes leave the memory and the graphics card. **Reload** brings it back exactly as it was, without Revit or the file.
- In Compare the old and the new version are unloaded together. A click on a change of an unloaded model shows its outline and a Reload button.
- Clash: **Unload** under every model. Its clashes stay in the list; **Run clash tests** first reloads the models the ticked tests need, so no clash is missed. A model open in Compare / View and in Clash is unloaded in both.
- The shapes wait on this computer's disk (in the browser's storage) and are deleted when the page is closed. When the disk is full the model simply stays loaded.

**Clash overview, and models one by one**
- After a run Clash shows an overview first, like Compare: all clashes in 3D and a table with the number of groups and clashes by **Models**, **Level** or **Type** (element types). Click a row to filter the list and the 3D view, click it again or **Clear** to take the filter off. The filters combine. It no longer jumps to the first clash.
- Excel: the same counts are on the Summary sheet, and only the clashes that the filters show are listed.
- A file open in Compare / View can hold several models (a comparison of several models, a Team view, a snapshot with links, several IFC files). Clash used to put all of them on one discipline: after comparing 3 models, ARC held the old version of all 3 and CST the new version of all 3. Now every model is listed on its own, with its own scan time.
- **Add the N open models, each to its discipline**: one click fills ARC, CST and MEP. The discipline comes from the model name (ARC, CST, STR, C&S, MEP, ACMV...), else from what is in the model. Old versions are not added.
- Each model has a list to move it to another discipline. The choice is remembered for that model.

**A clicked change is boxed and easy to see**
- Compare: a click on a change (list, Prev / Next) puts a tight **Section Box** around its old and new shape. The new shape is solid in its status colour, the old one is see-through red with a red outline, everything else is faint grey. Before, the view only zoomed there, and the coloured old shapes of other elements could cover it.
- **Show whole model** or Esc goes back. **Box** below the list switches the Section Box off. A Section Box you made yourself stays while the element is in it. Jump to Revit still uses the padding from Settings.
- An element without a 3D shape in its snapshot is shown as a see-through box, and the page says so.

**Compare one model, several models or the whole project**
- **Snapshots** (Compare): choose **One model**, **Several models** or **All (whole project)**. Every model, also a linked one, is compared only with its own older version: the version before the newest one, the last version up to a day, or the versions you choose in its row. A model with one version is listed and left out.
- The results start with a table of changes per model. Click a model to see only its changes in the list, the counters and 3D (the other models turn grey); **All** goes back. Also in **Group by model**, the Summary tab and the Excel file.
- **Several IFC files...** (arrow next to Compare, or drop several files on A or B): old and new files are paired by name and compared in one go.
- Models copied from each other, with the same GUIDs, are no longer mixed up in one comparison.

**Simpler download**
- `Install-ModelCompare.zip`: extract it and double-click `Install-ModelCompare.bat`, the only file outside the folder `data`. It is plain text and only copies files, no admin rights; the web app goes to `%LOCALAPPDATA%\ModelCompare\app`, so the download can be deleted afterwards.
- It shows which version was installed or updated and what is new, waits when Revit has to be closed, and refuses to put an older version over a newer one.
- `ModelCompare_<version>.zip` stays: Check for Updates needs it.

**Show in Web**
- **Show in Web** uses Revit's Section Box only when it was made for the picked elements. A box that still sits around something else, or that is much larger, is replaced by a box around the picked elements; **Use Revit's Section Box** switches to Revit's.
- While Revit is busy the page already shows the box around the element instead of the old one.
- When the element is not in the loaded model, the box of the previous Show in Web is removed.
- A model linked more than once: the copy that was picked is selected, not the first one.
- The message says when a filter or a section cut hides the element.

**Compare**
- One snapshot with the whole model and one with only its links (or only the model) no longer shows every missing element as **Deleted** or **Added**: what only one of the two contains is left out, and the message names it.
- Two snapshots with no model in common stopped with "Invalid instanceId 0". The page now says that there is nothing to compare and what each snapshot contains.
- **Latest vs previous** takes the last earlier version that scanned the same part.
- An element of a linked model that was copied from another model keeps its partner when the two snapshots hold different links.
- When the files of the web app were moved while the page was open, reading an IFC file says to click Reload in Revit and refresh the page (before: "Web worker error").

**Section handles**
- Dragging the Section Box arrows (Compare, View, Clash) or the ✂ of a cut could move the opposite way, or not react to left / right, when the model was zoomed out (about 100 m and further) or the arrow pointed at the viewer. The handle now follows the mouse at every zoom and angle, and its arrow shows the way that pushes outwards.
- The ↻ knob of the Section Box follows the mouse around the box; before, it turned the other way when seen from the opposite side.

**Project window (Settings > Project > Open)**
- The models of a project with their newest snapshot (number, time, who), a **New** mark, and buttons to open the newest version in View or compare it with the one before.
- **People**: who took snapshots and who is in the issues, with the number of issues to fix. **+ Name** adds a name to choose as Responsible in issues; no e-mail and no sign-in. The names are kept in `catalog.json` next to the snapshots.
- **Activity**: every snapshot and every change to an issue, newest first, with search and Excel export. Snapshots that were deleted are not listed. An issue made on an IFC file, or on a model name that exists in two projects, belongs to no project and is not listed.

**Jump to Revit**
- Revit now looks from the same side as the web, in Compare, View and Clash, and zooms to the Section Box as it is seen from there. Before, only the box was the same and Revit kept its own viewing direction. A locked view is left as it is. Revit draws without perspective and shows every link that is visible in the view, so the two pictures are alike but not pixel for pixel.
- **Jump from an issue** goes to the saved box and direction, also when the box is switched off, another element or clash is open, the clash is no longer in the list, or the element is not in the open model (then only the box is opened and the page says so).
- Resolved clashes can be jumped to as well.

**Clash**
- The same linked model in both files (for example a snapshot with its links on each side) is counted once. Before, when one of the two snapshots was taken without 3D shapes, the model was tested against its own copy and gave thousands of false clashes. A message names the model and the discipline it is counted in.
- A snapshot without 3D shapes borrows the shapes of the same elements from another open snapshot, so a tree is no longer a solid red box.

**Issues: who created and who fixes**
- **New issue** shows and asks for **Created by** (remembered) next to **Responsible**. The issue list, the issue itself and the table show both, and "Not assigned" when nobody is responsible.
- A line in each issue says who has to act now, with the buttons **Mark resolved**, **Approve**, **Reject** (with a reason, kept as a comment) and **Reopen**. The Issues tab can be filtered by **Created by me**.
- Dates in issues are always day/month/year, also when Windows or the browser is set to US English. The Excel Issues sheet and e-mails use the same format. Saved issues are not changed.
- Fixed: without a shared folder, an issue made in Clash could be lost when another one was made in Compare afterwards, or the other way round.

**Compact screen**
- The header is one row. Excel and PDF are under **Export**, Colorize Revit, Clear colours and the connection status under **Revit**, Settings, panel layout, Focus, show / hide panels and the theme under **⋯**, Tolerance under the arrow next to **Compare**.
- The list has its change counts as small chips, and the category / level tree opens from the **Filter** button, so many more rows are visible.
- The 3D toolbar is one row: **3D view**, Fit, Measure, Detail, **Cut**, **Display**, **Views**, undo and redo. Older guides that name a button by its old place still name the same button, now inside one of these menus.
- Clash shows one line per discipline; **＋** adds a model that is already open or IFC files.

**Detail level**
- **Detail: Coarse / Medium / Fine** above the 3D view, in View and Compare, for snapshots (old ones too) and IFC files. Fine is the model as before. Medium and Coarse draw lighter shapes made in the browser from the Fine ones: round pipes get fewer sides, dense wire fences become flat panels at Coarse. No element is dropped or replaced by a box. These are not Revit's own Coarse / Medium shapes (no single-line pipes).
- Only the picture changes: Compare, Clash and Jump to Revit give the same results at every level. Selection, cuts, colours and hidden elements stay, undo works, and the choice is remembered. Measure reminds you to use Fine for exact sizes.
- At Medium and Coarse the selected or isolated elements stay at that level; at Fine they are shown in full detail as before.

**Fixes**
- Snapshots window: small text and the A / B / Open marks are readable in light and dark.
- The "What to include" card and the empty list no longer mention a snapshot after Sync, which was removed in 2.12.2.

**Licenses**
- Complete list of third-party licenses, also for the libraries inside web-ifc and jsPDF. The single file `ModelCompare.html` now holds all license texts.

## [1.4.0] - clash on snapshots, connection code, faster first Jump, Noise, new icons (add-in 2.13.0)
Updating from 1.3.5 needs Revit closed once, because the part that Revit keeps open changed (new Reload icon). The add-in says so and installs after you close Revit.

- **Clash on Revit snapshots follows the same rules as on IFC files.** Snapshots use Revit category names (Pipes, Walls, Rooms), the rules only knew IFC classes. Now rooms, spaces, areas, openings, masses, terrain and helper lines are never tested; pipes, ducts, trays and conduits through walls, floors and roofs are typed **Penetration**; IFCCOVERING in the ignore box also means ceilings and insulation. The box takes Revit categories too, separated by commas (`Ceilings, Cable Trays`).
- An element that is in two files (a linked model scanned again with the host) counts once in Clash. An element without any shape is left out. Clash says so when a snapshot was taken without 3D shapes, because boxes find too many clashes.
- After the update, clashes with rooms and the like that were found before turn to *Resolved* at the next run.
- **Only the Model Compare page can talk to the add-in.** Until now any website open in the same browser could read snapshots and send commands to Revit through a sandboxed frame. The normal page (`localhost:48591/app`, Start-WebApp) works as before. The single file `ModelCompare.html` opened from disk asks once for a **connection code**: click **Revit: enter code** and type the code from **Bridge Status** in Revit.
- **Faster first Jump**: the add-in finds the element directly by its id instead of reading the whole model and all links first. The whole model is still read when an element cannot be found that way (IFC without element ids, or an element that is no longer in the model).
- **Noise** button in Compare: lists parameters that changed on many elements at once (a save date, a code filled in for the whole project), with counts and an example. Tick the ones that do not matter and compare again. Nothing is ignored by itself, and it can be undone in the same place.
- The type parameter "Edited by" is left out like the element's own "Edited by".

**Icons (add-in 2.12.4)**
- New ribbon icons: one colour (light blue #7FB8F5), thin line shapes, for all seven buttons. No other change. The **Reload** icon is in the shell, so Revit must be closed once when installing.

## [1.3.5] - Team view, Reload, faster snapshots, colours by discipline (add-in 2.12.2)
This release also holds everything that was developed after 1.3.2 (web 1.3.3 and 1.3.4, add-in 2.9.3 to 2.12.2). Add-in 2.12.2 is the first version with the Reload button; the update itself still asks you to close Revit once, because the add-in shell changes.

**Team view: true shapes, rooms stay off (web only)**
- **Team view borrows 3D shapes.** A scan made with 3D shapes off (boxes only) takes the shapes of the newest 3D scan of the same Revit file, element by element, but only where the element is the same one (same id and link, same box size, volume and area). Nothing is invented: elements that do not match keep their box.
- **Rotation is applied.** When a model's project north differs from the first model's, the web turns it into the first model's direction (before, it only warned).
- **A model is drawn once.** A model's own snapshot and a copy of it taken as a link of another model are recognised as the same model (same name and about 30% shared element ids) and drawn once; the newest scan stays, the model open in Revit keeps its own.
- The eye and **Only** of a model row no longer switch on the *helpers* (Rooms, Spaces, grids, origin points). A Room is a solid volume that can stand higher than the roof and looked like a slab over the building. Helpers have their own eye; **All** still shows everything.

**Add-in 2.12.2**
- **No automatic snapshot any more** (after Sync with Central or after Save to cloud). A snapshot is taken only when you press Snapshot, like Dalux where the model is updated only when you upload. The `autoSnapshot` setting is gone; an old `settings.json` that contains it is simply ignored.

**lighter snapshots (add-in 2.12.0)**
- **Unchanged linked models are not read again.** When Revit reports the same file version of a link as in an earlier snapshot of this model, its elements are taken over from that file. The open model is always read in full. Nothing is left out: about 120 elements spread over the link are read from Revit again and compared (all parameters, type parameters and shape), and one difference means the whole link is read. The same goes for a damaged file, another position of the link, other worksets switched off, another Revit or add-in version. The message at the end says how many elements were taken over. The first snapshot after installing 2.12.0 reads everything. Switch off with `"reuseLinks": false` in `settings.json`.
- **Revit reacts faster while a snapshot runs**: short slices (40 ms) while you work in Revit, longer ones when you do not; the time is checked after every element, and the reduction of 3D shapes runs on low-priority background threads. The shapes are the same as before.

**Team view, less memory (add-in 2.11.1)**
- **Team view** (Snapshots > a project > *Team view*): the latest snapshot of every model of the project (ARC, C&S, ME, ...) opens together in View as one picture, each model as its own entry in the Model tree. Everybody takes snapshots of their own model into the same folder (a shared OneDrive / SharePoint folder, set in the add-in or opened with **Open folder...**); you no longer need a link to the other disciplines. Untick a model to leave it out. A **linked model scanned on its own** (Take snapshot > What to include > untick the open model and the other links) is its own entry, named after the link, so scans of the open model and of each link can be switched on and off one by one; a link that the newest full scan already holds is not listed twice. The model open in Revit goes first, and **Jump to Revit** works from it.
- **New version marks**: after you opened a Team view, the **Snapshots** button shows "(n new)" when a colleague saved a newer snapshot of one of its models (the list is read again every minute), and the model is marked *New* in the dialog.
- **Models are lined up by shared coordinates.** The snapshot header now carries where the model's shared coordinates are (`shared`, add-in 2.11.0); the web moves every model into the first model's coordinates. Only the shift is corrected: if a model's project north differs from the first one, the web says so (the picture would look turned). Snapshots made before 2.11.0 have no placement: they are drawn at their own origin and the web says so; take a new snapshot of them.
- Jump to Revit from Team view: an element of another model is never looked up by id in the open model (the ids mean something else there); the Section Box is placed at its position.
- **Less memory**: element parameters are no longer copied into every element. They are put together when you look at an element, filter, compare or open the tree, from the data the file already holds (type parameters exist once per type). On a test model of 60,000 elements with about 55 parameters each, memory fell from 270 MB to 154 MB and the model was ready 3.5x faster.
- The **colour legend** (Colour by Discipline) can be folded to its title with a click and stays folded; the colours stay.
- The snapshot header records **where the time went** (`timingsMs`: element list, reading elements, geometry, parameters), to see what a faster snapshot should work on.

**Reload without closing Revit, Show in Web with the Section Box (add-in 2.10.2)**
- Fix: long thin parts (e.g. a 4 mm fence rail running round the site) could show as a **large grey plate** over the model. The add-in's mesh reduction no longer lets a surface grow; for snapshots made before 2.10.2 the web leaves out triangles far larger than the element itself.
- **Worksets that are off in Revit** ("Visible in all views" unticked, or closed; open model and links) are written in the snapshot (`offWorksets`) and start hidden in the web, like in Revit. **Model tree > Worksets off in Revit** switches them on, one by one or all; the choice is remembered per model. Needs a new snapshot. Settings of a single Revit view are not used.
- **Show in Web cuts the model like Revit does.** When the open 3D view has a Section Box, the web app uses that same box (position, size and rotation). Without one it puts a box around the selected elements (10% margin, at least 1 m), so an element inside the building is not hidden by walls and floors. **Show whole model** removes the box and keeps the elements highlighted.
- **Reload button** (Add-Ins > Model Compare): the add-in is now a small shell that stays in Revit and a core (`core\ModelCompare.Core.dll`) with everything else. A new core is loaded by clicking **Reload**, with Revit and the model open. If the new version does not start, the running one goes on; the button can also go back to the version before. A running snapshot must finish (or be cancelled) first.
- **Check for Updates** downloads, installs and reloads in one go, with Revit and the model open. An update that was downloaded in the background can be installed the same way, or is installed when you close Revit. Only a version that changes the shell needs Revit closed, and the add-in says so.
- Installer: Revit only has to be closed when the shell itself changes; otherwise it installs with Revit open and tells you to click Reload.
- Fix: after a Revit restart, a web page that was still open could ignore the first clicks on **Show in Web**.

**fit on open, discipline colours, fence panels, reopen cache (web 1.3.3 to 1.3.5, add-in 2.9.3 to 2.9.6)**
- **The model opens fitted to the screen** and the mouse wheel zooms towards what is under the cursor. Fit ignores terrain and site slabs far bigger than the building.
- **Elements that Revit gives no shape** (shaft openings, floor opening cuts, railing containers, ...) are no longer drawn as large floating plates. They stay in the list and in Compare. Detail Items, Generic Annotations and Revision Clouds (2D, view specific) are not read as model elements.
- **Colour by Discipline** (toolbar, Original / Discipline), Dalux style: ducts and MEP in purple, fire pipes red, water blue, drain orange, steel and facade green, concrete blue-violet, architecture light grey. A legend lists the classes. In Compare only unchanged elements take the discipline colour. Light and dark themes have their own colours.
- **Fences and other lattices**: a dense bar fence of tens of thousands of triangles is drawn as thin panels per straight run when the model is over the triangle budget (kerb, posts and rails stay real). The add-in keeps the real bars up to 250,000 triangles per element and uses the same panel method above that, instead of leaving the element without a shape.
- **Faster reopen**: the parsed snapshot and the simplified shapes are kept in the browser (IndexedDB, up to 1.5 GB, cleared from Settings). A real 40 MB snapshot opens in 3.5 s instead of 19 s.
- **Less memory** and Clash on big snapshots: copies kept after upload are dropped; Clash draws the simplified shapes but calculates with the exact ones.
- Add-in: the end of a snapshot was very slow on large fences (a hash collision in the mesh reduction); fixed, output unchanged. Snapshot lists no longer file new snapshots under "Older snapshots" (format 2 header). Old snapshots are never deleted by default (`keep` 0). The Snapshots dialog has a **Time** column (how long each snapshot took, last and average).

## [1.3.2] - choose which links go into a snapshot (add-in 2.9.2)
- **What to include** before each snapshot: the open model is always included; each loaded linked model has a checkbox and its element count (a link placed twice counts twice), plus **3D shapes** on/off (off = boxes only, much faster). The choice is remembered per model (`%APPDATA%\ModelCompare\snapshot-choices.json`) and is also used by the Revit **Snapshot** button and the automatic snapshot after Sync.
- The list in **What to include** no longer jumps when you tick or untick a link. The first row is the **open model** (the file open in Revit, not a link) and can now be left out to take the links only (`skipHost`, header `skippedHost`). Links are sorted A-Z, loaded ones first; a link that is not loaded says why (unloaded, unloaded for you, file not found or no access, closed workset).
- Faster: elements that belong to one view (tags, dimensions, text, detail lines...) are skipped before anything is read, so the % now counts only elements that are really read.
- Better **time left**: based on the speed of the last ~45 s, so a heavier link later in the list corrects the estimate quickly. Still an estimate.
- Fix: opening a very large snapshot (e.g. 555 MB with many links) gave **"Snapshot read error: Failed to fetch"**. The add-in sent the file fine; the browser could not hold its ~1.9 GB of text in one string. The web now reads snapshots piece by piece, so a file of any size opens, with a "Reading snapshot (N MB)" progress bar.
- **Snapshot format 2** (add-in 2.9.2), about 3x smaller: 3D shapes are packed (delta + varint), identical shapes are written once, and type parameters are written once per type instead of on every element. Older snapshots still open; the web reads both formats.
- A browser can draw a few million triangles. When a model has more, **every mesh is simplified a little more, step by step, until it fits; nothing is turned into a box**. The allowed shape error is a small share of each element's smallest size (a 100 mm pipe stays round), so pipes, fittings, valves and equipment stay recognisable. Selected or isolated elements (up to 3,000 shown) are drawn in full detail, and Clash always uses the full-detail shapes. Identical elements (same family type and orientation) are stored once and drawn as instances, which saves memory. The budget follows the graphics card (about 8 million triangles on office PCs, 16 million on NVIDIA / AMD cards). Boxes are only used for elements that have no 3D shape at all. Simplification uses [meshoptimizer](https://github.com/zeux/meshoptimizer) (MIT).
- **Undo / redo** in the 3D view: Ctrl+Z, Ctrl+Y (or Ctrl+Shift+Z) and the ↶ ↷ buttons, up to 10 steps per model. Covers cuts and the Section Box, hide / isolate / ghost / colours, the Model tree and presets, filters and the selection (not the camera). Typing in a text box keeps the browser's own undo.
- Opening a snapshot from the Snapshots dialog shows a progress card (download with %, then reading), and the button label no longer gets cut off ("Loading…").
- Compare of two snapshots taken with different links: links that are in only one of them are left out on both sides (otherwise every element of that link would show as added or deleted); the result message names them. The snapshot file records the links that were left out (`skippedLinks`).

## [1.3.1] - snapshot in the background, with progress (add-in 2.9.1)
- Fix: on a large project, **Take snapshot now** looked like it did nothing and Revit was slow. The snapshot ran in one go on Revit's main thread (Revit frozen until done), and the web stopped waiting after 90 s, so it refreshed the list before the file existed.
- The snapshot now runs in small steps while Revit is idle, so Revit stays usable; the file is written in the background. Same for the ribbon **Snapshot** button (a message shows when it is saved) and the automatic snapshot after Sync. One snapshot at a time. Elements changed while it runs are taken as they are when read.
- Progress in the Snapshots dialog: %, stage, current model or link, elements checked, **time left (estimate)** and **Cancel**. The % is exact by element count; the time left is estimated from the speed so far. You can close the dialog while it runs; the list updates when the file is saved. A snapshot started in Revit (ribbon or Sync) shows there too.
- Add-in endpoints: `GET /snapshot/progress`, `POST /snapshot/cancel`; `POST /snapshot` returns at once with `started: true`.

## [1.3.0] - automatic updates (add-in 2.9.0)
- **The add-in updates itself.** At Revit start-up (and at most every 6 hours) it asks the latest GitHub release of this project whether a newer version exists. If so, it downloads `ModelCompare_<version>.zip` in the background, checks it against the `.sha256` file (a wrong hash deletes the download), shows a Windows notification "Model Compare update ready", and installs it **after you close Revit** (Revit locks the DLL while it runs). No admin rights are needed.
- The installer replaces the add-in for every Revit year that has Model Compare, and the web files in the folder used by the add-in. The previous version is saved in `%LOCALAPPDATA%\ModelCompare\backup` (3 kept); if a copy fails, that version is restored. Snapshots, projects and settings are never touched.
- Next time you start Revit, a one-time **What's new** window shows this changelog section.
- New ribbon button **Check for Updates**: shows installed / latest version, checks now, downloads on request, and switches automatic updates on or off (setting `autoUpdate` in `%LOCALAPPDATA%\ModelCompare\update.json`).
- Works behind a company proxy (uses the Windows proxy and your sign-in). No network, no release or a bad file: nothing happens and the problem is only written to `%TEMP%\ModelCompareBridge.log`.
- Only `github.com` hosts are accepted for downloads; zip entries that would leave the target folder are refused.
- The first install of 1.3.0 is manual (Install-ModelCompare.bat); every update after it is automatic.
- Tests: `tests/updater` (version compare, wrong hash, no network, missing files, zip-slip) in the add-in source repository.

## [1.2.0] - one window, many projects, Dalux-style visibility (add-in 2.8.0)
- **Compare, View and Clash run in one window.** Clash opens inside the same page and is only hidden when you go back, so models loaded in View / Compare and everything loaded or computed in Clash stay loaded. Theme and panel layout apply to both at once. No layout shift when switching.
- Clash: **Open model** on each discipline box reuses a model already open in Compare / View (no second IFC read).
- New **Snapshots** dialog: Projects > Models > Versions, for people who work on many projects. Search, sort, the project and model open in Revit first. A / B are always two versions of the same model; **Latest vs previous** picks both. Rename and add notes to projects, models and versions; move older snapshots to a project; delete a version (moved to `_deleted`, not erased). **Open folder...** lists a snapshot folder without Revit.
- New **visibility tree** in the Model tab (like Dalux or Revit Visibility/Graphics): Model (host and each link) > Discipline > Category > Type, plus Levels. An eye on every node (parents show mixed), **Only**, All / None / Reset, search, hidden or ghosted, named presets (e.g. "Plumbing + Ducts"), remembered per model. Toggles stack, so you can show several categories at once. Helper categories (center lines, etc.) start hidden. **Fit selection** with nothing selected fits what is visible.
- Dockable / floating panels, Light / Dark / System theme.
- Add-in 2.8.0: snapshots are stored as `<Snapshots>\<Project> [id]\<Model> [id]\` (project from ACC, else Project Information, else the model folder; model from the cloud model / central file, so local copies are one model). Same model name in two projects no longer mixes. New endpoints `POST /snapshots/delete`, `POST /snapshots/catalog`, `GET /snapshots/file?rel=`. Older snapshots are not moved; the web still lists them.
- Add-in: **Show in Web** ribbon button selects the Revit selection in the web app.
- Not yet verified in real Revit: the new snapshot folders with cloud (ACC) models.

## [1.1.0] - first public release (add-in 2.6.5)
Compare Revit versions without exporting IFC (snapshots). The web app is open source (MIT); the Revit add-in is a free closed-source download.

- Add-in: **Snapshot** button in the Model Compare ribbon panel. It saves the open model (identity, level, position box, volume/area, all instance and type parameters) as a compressed `.mcsnap.json.gz` file, in a few seconds.
- Add-in: a snapshot is also saved automatically after every Sync with Central (switch off with `"autoSnapshot": false` in `%APPDATA%\ModelCompare\settings.json`). The last 50 per model are kept.
- Add-in: new bridge endpoints `GET /snapshots`, `GET /snapshots/file`, `POST /snapshot`. `/focus` accepts `uniqueId` and `space: "revit-internal"`, so a jump finds the exact element without an IFC transform.
- Web: **Snapshots** button lists the snapshots of the open Revit model; choose one as old (A) and one as new (B), or drop snapshot files on the A / B boxes. The compare lists, filters, cuts, issues, Excel and PDF work as with IFC.
- Add-in: snapshots include a coarse 3D mesh per element (limit 4000 triangles, else a box), the elements of loaded linked models, and volume / area from the element solids when Revit has no computed value. Settings: `includeMesh`, `maxTriangles`, `includeLinks`.
- Add-in: also snapshots after "Save to cloud" of a cloud model that is not workshared; two events within 90 s make one snapshot.
- Web: 3D draws the stored meshes (boxes where there is none). Elements of linked models are found by link + UniqueId.
- Not verified in real Revit: automatic snapshots after Sync / Save to cloud, opening older versions from Version history, and UniqueId stability across cloud versions. Verified: manual snapshot of a local model in Revit 2027.
- Tests: `node --test tests/` (snapshot reading, comparison, meshes, 20 000 elements).
- Comparing a snapshot with an IFC file only compares data, added and deleted elements (no geometry changes).
- Web fix: after Compare the 3D view now frames the model correctly. Fit all ignores far-away outlier elements (2%-98% of the element centres), fits again after 0.1 s and 0.6 s unless you already moved the camera, and the scene origin comes from the first real model element (not a CAD import or sheet).

## [1.0.0] - 2026-12-19
First version published on GitHub.

- Compare mode: two IFC versions side by side, with Added / Deleted / Geometry changed / Parameters changed lists.
- Jump to Revit: the add-in opens a 3D view with a Section Box around the selected element.
- View mode for one model, section tools, filters, Locations tab.
- Clash page (ARC / CST / MEP) with grouping, statuses and Jump to both elements.
- Team Issues shared through a synced folder.
- Excel and PDF reports.
- Revit add-in source for Revit 2020–2027.