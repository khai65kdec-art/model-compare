# Model Compare: quick guide

See what changed in a Revit model between two moments, then jump to that exact place in Revit.

Tiếng Việt: [HUONG_DAN.md](HUONG_DAN.md) · PDF: [ModelCompare_UserGuide.pdf](ModelCompare_UserGuide.pdf) · More depth: [detailed guide](GUIDE_DETAILS.md)

For version 1.9.8 (Revit shows 2.14.17).

## 1. Install

Only once. Close Revit first.

> **Extract All** first. The installer does not work from inside the zip.

**Step 1.** Download **[Install-ModelCompare.zip](https://github.com/khai65kdec-art/model-compare/releases/latest/download/Install-ModelCompare.zip)**.

**Step 2.** Right-click the downloaded file and choose **Extract All**.

<img src="https://raw.githubusercontent.com/khai65kdec-art/model-compare/main/docs/images/guide/install-1-extract.png" alt="Right-click the downloaded file and choose Extract All." width="620">

**Step 3.** In the new folder, double-click **Install-ModelCompare**.

<img src="https://raw.githubusercontent.com/khai65kdec-art/model-compare/main/docs/images/guide/install-2-run.png" alt="In the new folder, double-click Install-ModelCompare." width="620">

**Step 4.** When you see **Installed version**, it is done. Press any key to close.

<img src="https://raw.githubusercontent.com/khai65kdec-art/model-compare/main/docs/images/guide/install-3-done.png" alt="When you see Installed version, it is done. Press any key to close." width="620">

**Step 5.** Open Revit and choose **Always Load** if it asks.

<img src="https://raw.githubusercontent.com/khai65kdec-art/model-compare/main/docs/images/guide/install-4-always-load.png" alt="Open Revit and choose Always Load if it asks." width="620">

## 2. See what changed

Take one snapshot before your changes and one after, then compare.

**Step 1.** Open your model in Revit, go to the **Add-Ins** tab and click **Model Compare** to open the web page.

<img src="https://raw.githubusercontent.com/khai65kdec-art/model-compare/main/docs/images/guide/compare-1-open-web.png" alt="Open your model in Revit, go to the Add-Ins tab and click Model Compare to open the web page." width="620">

**Step 2.** On the web page, click **Snapshots**.

<img src="https://raw.githubusercontent.com/khai65kdec-art/model-compare/main/docs/images/guide/compare-2-snapshots.png" alt="On the web page, click Snapshots." width="620">

**Step 3.** Click **Take snapshot now** and wait until it is done.

<img src="https://raw.githubusercontent.com/khai65kdec-art/model-compare/main/docs/images/guide/compare-3-take.png" alt="Click Take snapshot now and wait until it is done." width="620">

**Step 4.** If this window appears, click **Start snapshot**. From the second snapshot on, only what changed is read again. After a Sync all of the model is read again. To read all of the model, click **Read everything again**.

<img src="https://raw.githubusercontent.com/khai65kdec-art/model-compare/main/docs/images/guide/compare-4-start.png" alt="If this window appears, click Start snapshot. From the second snapshot on, only what changed is read again. After a Sync all of the model is read again. To read all of the model, click Read everything again." width="620">

**Step 5.** Change the model in Revit as usual, then click **Take snapshot now** once more.

**Step 6.** Choose your model and click **Latest vs previous**.

<img src="https://raw.githubusercontent.com/khai65kdec-art/model-compare/main/docs/images/guide/compare-5-latest.png" alt="Choose your model and click Latest vs previous." width="620">

**Step 7.** Click **Compare** at the bottom.

<img src="https://raw.githubusercontent.com/khai65kdec-art/model-compare/main/docs/images/guide/compare-6-compare.png" alt="Click Compare at the bottom." width="620">

**Step 8.** Click a line to see the change: red is old, orange is new.

<img src="https://raw.githubusercontent.com/khai65kdec-art/model-compare/main/docs/images/guide/compare-7-change.png" alt="Click a line to see the change: red is old, orange is new." width="620">

> Already in Revit? The **Snapshot** button on the Add-Ins tab does the same.

## 3. Jump to that place in Revit

The model must be open in Revit.

**Step 1.** With a change selected, click **Jump to Revit**.

<img src="https://raw.githubusercontent.com/khai65kdec-art/model-compare/main/docs/images/guide/jump-1-button.png" alt="With a change selected, click Jump to Revit." width="760">

**Step 2.** Revit opens that place with the element already selected.

<img src="https://raw.githubusercontent.com/khai65kdec-art/model-compare/main/docs/images/guide/jump-2-revit.png" alt="Revit opens that place with the element already selected." width="620">

**Step 3.** Back on the web page, click **✓ and next** to mark it as checked and go to the next one.

<img src="https://raw.githubusercontent.com/khai65kdec-art/model-compare/main/docs/images/guide/jump-3-next.png" alt="Back on the web page, click ✓ and next to mark it as checked and go to the next one." width="620">

## 4. See several models together

For example architecture and structure in one picture, without opening each file.

**Step 1.** On the web page, click **Snapshots**.

**Step 2.** In the **Team view** box, tick the models you want. Every linked file has its own row; what is not ticked is not loaded.

<img src="https://raw.githubusercontent.com/khai65kdec-art/model-compare/main/docs/images/guide/team-1-tick.png" alt="In the Team view box, tick the models you want. Every linked file has its own row; what is not ticked is not loaded." width="620">

**Step 3.** Click **Open ... together**. The models appear in one picture.

<img src="https://raw.githubusercontent.com/khai65kdec-art/model-compare/main/docs/images/guide/team-2-open.png" alt="Click Open ... together. The models appear in one picture." width="620">

## 5. Measure a distance

Works in Compare and View.

**Step 1.** Above the 3D view, click **Measure**.

<img src="https://raw.githubusercontent.com/khai65kdec-art/model-compare/main/docs/images/guide/measure-1-button.png" alt="Above the 3D view, click Measure." width="620">

**Step 2.** Click the start point (blue ring), then the end point (red ring). The length is shown between them.

<img src="https://raw.githubusercontent.com/khai65kdec-art/model-compare/main/docs/images/guide/measure-2-points.png" alt="Click the start point , then the end point . The length is shown between them." width="620">

**Step 3.** Press **Esc** to stop. **Remove measurements** removes them all.

## 6. Check for clashes

Find where the disciplines run into each other.

**Step 1.** On the web page, click **Clash**.

<img src="https://raw.githubusercontent.com/khai65kdec-art/model-compare/main/docs/images/guide/clash-1-open.png" alt="On the web page, click Clash." width="760">

**Step 2.** Click **＋** to add each model on its own line: architecture (ARC), structure (CST), services (MEP).

<img src="https://raw.githubusercontent.com/khai65kdec-art/model-compare/main/docs/images/guide/clash-2-add.png" alt="Click ＋ to add each model on its own line: architecture , structure , services ." width="620">

**Step 3.** Click **Run clash tests**.

<img src="https://raw.githubusercontent.com/khai65kdec-art/model-compare/main/docs/images/guide/clash-3-run.png" alt="Click Run clash tests." width="620">

**Step 4.** Click a line to see the two elements that clash.

<img src="https://raw.githubusercontent.com/khai65kdec-art/model-compare/main/docs/images/guide/clash-4-group.png" alt="Click a line to see the two elements that clash." width="620">

## 7. Update

No need to download it again.

**Step 1.** In Revit, click **Check for Updates**, then choose to install the new version.

<img src="https://raw.githubusercontent.com/khai65kdec-art/model-compare/main/docs/images/guide/update.png" alt="In Revit, click Check for Updates, then choose to install the new version." width="760">

## If something goes wrong

| You see | Do this |
|---|---|
| The installer says Windows has marked the files | Right-click the zip, choose **Properties**, tick **Unblock**, press OK, then Extract All again. |
| A company PC blocks the file or scans it | Wait for the scan, or ask IT to approve the file. |
| No Model Compare in the Add-Ins tab | Close and reopen Revit, and choose **Always Load** when it asks. Still not there: run the installer again. |
| You installed while Revit was open | In Revit click **Add-Ins > Model Compare > Reload**. |
| The web page is not connected to Revit | Open Revit and the model first, then open the web page with the **Model Compare** button in Revit. |
