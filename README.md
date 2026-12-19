# Model Compare

Compare two versions of a Revit model in a web viewer, then jump straight to any changed element in Revit: the add-in opens a 3D view with a Section Box around it, so you don't have to hunt for it.

- Compare two IFC files, or two Revit **snapshots** (no IFC export needed, also for cloud models).
- Dalux-style viewer: section cuts on X / Y / Z, filters, isolate / hide / ghost, measure.
- Clash page (ARC / CST / MEP), team issues shared through a synced folder, Excel and PDF reports.
- Everything runs offline on your PC. No model data leaves the machine.

> **Open and closed parts.** The web app in this repository (viewer, compare, clash, issues, reports) is open source under the MIT License.
> The **Revit add-in is closed source**. It is not in this repository. It is free to use and is published as ready-built DLLs on the [Releases](../../releases) page, under the terms in `EULA.txt` inside each release.

![Compare two versions](docs/images/compare.png)

| Changed locations, each with Section Box / Jump | Clash groups between disciplines |
|---|---|
| ![Locations](docs/images/locations.png) | ![Clash](docs/images/clash.png) |

*Screenshots use the synthetic Substation sample in `examples/`.*

## Try it without Revit
1. Install Chrome or Edge on Windows.
2. Double-click `Start-WebApp.bat` and open http://localhost:48592/app (any static file server also works).
3. Add the sample files from `examples/Substation/` (ARC, CST, MEP, MEP_rev2) in the Clash page, or two IFC files of your own in Compare.

Don't open `index.html` straight from disk (file://): the browser can't load IFC files that way. `node scripts/build-single-html.cjs` makes a single file that does open by double-click.

## Add Jump / Section Box / Snapshots (needs the add-in)
1. Download `ModelCompare_<version>.zip` from [Releases](../../releases) and unzip it into a normal folder.
2. Close Revit, double-click `Install-ModelCompare.bat` (no admin rights, no SDK; Revit 2020 to 2027).
3. Open Revit, choose **Always Load**. The ribbon shows **Add-Ins > Model Compare**.

The web app talks to the add-in over `http://localhost:48591` (`/health`, `/focus`, `/colorize`, `/section`, `/snapshot(s)`). Nothing is sent to the internet.

## Documentation
[docs/GUIDE.md](docs/GUIDE.md) (English) · [docs/HUONG_DAN.md](docs/HUONG_DAN.md) (Tiếng Việt) · [docs/CHANGELOG.md](docs/CHANGELOG.md)

## Tests
`node --test tests/snapshot.test.mjs`, see [tests/README.md](tests/README.md).

## Contributing
Issues and pull requests are welcome for the web app. Bugs in the add-in can be reported as issues too, but its source is not public.

## License
Web app: MIT, see [LICENSE](LICENSE). Bundled libraries keep their own licenses, see [docs/THIRD_PARTY_LICENSES.md](docs/THIRD_PARTY_LICENSES.md). Revit add-in (release downloads only): see `EULA.txt` in the release.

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
