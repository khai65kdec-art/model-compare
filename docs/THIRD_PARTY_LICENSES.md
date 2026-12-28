# Third-party licenses

Model Compare's own code is under the MIT License (see [LICENSE](../LICENSE)), copyright Khai Nguyen Sy.
This page lists everything in this repository and in the release zip that was made by others.

## Libraries in the web app
They are in `web-ifc-assets/`, unchanged, except the font: each library file is identical to the one in the npm package of that version.
The full license text is kept next to each library.

| Library | Version | Copyright | License | Files | License text |
|---|---|---|---|---|---|
| [three.js](https://github.com/mrdoob/three.js) | 0.187.0 (r187) | three.js authors | MIT | `three/three.core.js`, `three/three.module.js`, `three/addons/controls/OrbitControls.js`, `TransformControls.js`, `three/addons/lines/LineMaterial.js`, `LineSegments2.js`, `LineSegmentsGeometry.js` | `three/LICENSE` |
| [web-ifc](https://github.com/ThatOpen/engine_web-ifc) | 0.0.81 | That Open Company and contributors | MPL-2.0 | `web-ifc-api-iife.js`, `web-ifc.wasm` | `web-ifc-LICENSE.md` |
| [meshoptimizer](https://github.com/zeux/meshoptimizer) (simplifier) | 1.3.0 | Arseny Kapoulkine | MIT | `vendor/meshopt_simplifier.js` | `vendor/meshoptimizer-LICENSE.md` |
| [jsPDF](https://github.com/parallax/jsPDF) | 4.2.1 | James Hall, yWorks GmbH and contributors | MIT | `vendor/jspdf.umd.min.js` | `vendor/jspdf-LICENSE.txt` |
| [jsPDF-AutoTable](https://github.com/simonbengtsson/jsPDF-AutoTable) | 5.0.9 | Simon Bengtsson | MIT | `vendor/jspdf.plugin.autotable.min.js` | `vendor/jspdf-autotable-LICENSE.txt` |
| [Noto Sans](https://github.com/notofonts/latin-greek-cyrillic) (font of the PDF reports) | 2.x, cut down to Latin, Vietnamese, Greek and Cyrillic letters | The Noto Project Authors | OFL-1.1 | `vendor/NotoSans-Regular.ttf`, `vendor/NotoSans-Bold.ttf` | `vendor/NotoSans-OFL.txt` |

### Libraries inside those libraries
| Inside | Library | License |
|---|---|---|
| web-ifc | [CDT](https://github.com/artem-ogre/CDT) 2.1.0 | MPL-2.0 |
| web-ifc | [GLM](https://github.com/g-truc/glm) 1.0.3, [spdlog](https://github.com/gabime/spdlog), [{fmt}](https://github.com/fmtlib/fmt), [fast_float](https://github.com/fastfloat/fast_float) 8.3.3, [stduuid](https://github.com/mariusbancila/stduuid), [unordered_dense](https://github.com/martinus/unordered_dense) 5.3.3 | MIT |
| web-ifc | [tinynurbs](https://github.com/QuimMoya/tinynurbs) | BSD-3-Clause |
| web-ifc | [earcut.hpp](https://github.com/mapbox/earcut.hpp) | ISC |
| web-ifc | [Emscripten](https://github.com/emscripten-core/emscripten) runtime, with musl and libc++ | MIT or NCSA; MIT; Apache-2.0 with LLVM Exceptions |
| jsPDF | [pako](https://github.com/nodeca/pako) 2.1.0 | MIT and Zlib |
| jsPDF | [omggif](https://github.com/deanm/omggif), WebP decoder (Dominik Homberger), jsPDF plugins by several authors | MIT |
| jsPDF | JPEG encoder (Adobe Systems) | BSD-3-Clause |
| jsPDF | MD5 (Joseph Myers), RGB color parser (Stoyan Stefanov), PDF encryption based on FPDF | free to use, as stated by jsPDF in the file |

Full texts: `web-ifc-assets/web-ifc-THIRD-PARTY.txt` and `web-ifc-assets/vendor/jspdf-THIRD-PARTY.txt`.

**Source code of the MPL-2.0 parts.** They are used unmodified. Their source is public:
[web-ifc 0.0.81](https://github.com/ThatOpen/engine_web-ifc/tree/43189a7d65cd6e471d3fb674939dd1844ee46ac6) and
[CDT](https://github.com/artem-ogre/CDT/tree/d66c2024ea3d7f06dca22bcbea93a8d5211ef5fb).
If these files are ever changed, the changed source must stay available under MPL-2.0.

## `ModelCompare.html` (single file in the release zip)
It holds the same libraries. `scripts/build-single-html.cjs` also puts all license texts above into the file
(open it in a text editor and search for `mcLicenses`). The file in release 1.4.0 was built before this was added; its license texts are in `web-ifc-assets/` in the same zip.

## Revit add-in (`prebuilt/` in the release zip)
Closed source, copyright Khai Nguyen Sy, see `EULA.txt` in the zip. The DLLs contain no third-party libraries.
They are built against the Autodesk Revit API through the [Nice3point.Revit.Api](https://github.com/Nice3point/RevitApi) packages (MIT), which are used for building only.
No Autodesk files are in this repository or in the release. Use of the Revit API is subject to Autodesk's terms.

## Fonts, icons, samples and pictures
- **Fonts:** the web app has no font files. It uses fonts that are already on the computer.
- **Fonts inside the PDF guides** (`docs/*.pdf`, only the characters used): Liberation Sans, JetBrains Mono, Noto Color Emoji (SIL OFL 1.1), DejaVu Sans (Bitstream Vera license), GNU FreeSans and GNU Unifont (GPL with font exception, which allows use in documents).
- **Icons:** drawn for Model Compare, no icon library.
- **Excel writer** `web-ifc-assets/xlsx.js`: Model Compare's own code, not SheetJS.
- **Sample files** `examples/Substation/*.ifc`: an invented building, made by `examples/make-substation.py`. Same MIT License as the code.
- **Pictures** in `docs/images`: screenshots of Model Compare. Some also show the window of Autodesk Revit.

## Trademarks
Autodesk and Revit are trademarks of Autodesk, Inc. Dalux, VietQR, MB Bank and other names belong to their owners.
They are named only to describe what the tool works with, how it looks or how to donate. Model Compare is not made or endorsed by any of them.
