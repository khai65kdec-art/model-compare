# Changelog

Versions follow [Semantic Versioning](https://semver.org/). Each release is tagged on GitHub (`vX.Y.Z`).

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
