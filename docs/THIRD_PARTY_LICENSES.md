# Third-party licenses

Model Compare's own code is under the MIT License (see [LICENSE](../LICENSE)). The web app ships
these third-party libraries unchanged in `web-ifc-assets/`. Each keeps its own license,
and the full license text is kept next to the library.

| Library | Version | License | Files in this repo | License text |
|---|---|---|---|---|
| [three.js](https://github.com/mrdoob/three.js) | r187 | MIT | `web-ifc-assets/three/three.core.js`, `three.module.js`, `addons/controls/OrbitControls.js`, `addons/controls/TransformControls.js`, `addons/lines/LineMaterial.js`, `LineSegments2.js`, `LineSegmentsGeometry.js` | `web-ifc-assets/three/LICENSE` |
| [web-ifc](https://github.com/ThatOpen/engine_web-ifc) (That Open Company) | 0.0.81 | MPL-2.0 | `web-ifc-assets/web-ifc-api-iife.js`, `web-ifc-assets/web-ifc.wasm` | `web-ifc-assets/web-ifc-LICENSE.md` |
| [jsPDF](https://github.com/parallax/jsPDF) | 4.2.1 | MIT | `web-ifc-assets/vendor/jspdf.umd.min.js` | `web-ifc-assets/vendor/jspdf-LICENSE.txt` |
| [jsPDF-AutoTable](https://github.com/simonbengtsson/jsPDF-AutoTable) | 5.0.9 | MIT | `web-ifc-assets/vendor/jspdf.plugin.autotable.min.js` | `web-ifc-assets/vendor/jspdf-autotable-LICENSE.txt` |

Notes
- `web-ifc-assets/xlsx.js` is Model Compare's own small .xlsx writer, not the SheetJS library. It is covered by [LICENSE](../LICENSE).
- web-ifc is MPL-2.0: its files are used unmodified. If they are ever changed, the changed source files must stay available under MPL-2.0.
- The Revit add-in (`SGValidateRevitBridge/`) builds against the Autodesk Revit API through the Nice3point.Revit.Api NuGet packages with `ExcludeAssets="runtime"`. No Autodesk files are included in this repository; Revit API use is governed by Autodesk's own terms.
