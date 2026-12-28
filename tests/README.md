# Tests

No Revit needed. Requires Node.js 18 or later. Run each file on its own:

```
for f in tests/*.test.mjs; do node --test $f; done
```

| File | Covers |
|---|---|
| `snapshot-v2.test.mjs` | reading snapshot files (formats 1 and 2), turning them into elements, comparing versions |
| `align.test.mjs`, `linkalign.test.mjs` | placing models by shared coordinates, project north difference |
| `teamfix.test.mjs` | Team view: borrowing shapes, same model recognised once, rotation |
| `team-models.test.mjs` | Team view: one row per model and link, only the ticked ones are read |
| `lattice.test.mjs`, `panel.test.mjs`, `lattice/cases.mjs` | fence / lattice panels and the triangle budget |
| `clashsnap.test.mjs` | Clash rules on Revit snapshots (categories, penetrations, elements in two files) |
| `detail.test.mjs` | detail level Coarse / Medium / Fine |
| `project-page.test.mjs` | Project window: models, people, activity |
| `viseye.test.mjs` | eye and Only of a model row leave out helpers (Rooms, Spaces) |
| `clash-models.test.mjs` | Clash: which models a file holds and their discipline |
| `scope.test.mjs` | Compare one model, several models or the whole project |
| `shape-diff.test.mjs` | moved openings and elements drawn again (Replaced) |
| `fixes.test.mjs` | fixes of the 2.14.1 test round |
| `team-round.test.mjs` | fixes of the 2.14.3 test round: values, placements, clash depth, level cuts, coordinates, file names |
| `first-user.test.mjs` | 2.14.6: clash point, search without accents, counters as filters, review ticks alone and in the whole project |
| `open-points.test.mjs` | 2.14.5: grids and levels in snapshots, structural walls, direction of a turned building |
| `ifc.test.mjs` | reading an IFC file: units, rooms, storeys, curved grid lines (`ifc-node.cjs` runs the reader in Node) |
| `measure.test.mjs` | Measure: visible edges, corners that catch the mouse, points on a cut |
| `xlsx.test.mjs` | Excel files within the limits of Excel |

`tests/fixtures/csharp-writer-v2.mcsnap.json.gz` is a snapshot file written by the Revit add-in's writer; the tests read it back to check that web and add-in agree on the format.
Browser tests (layout shift, themes, undo, clash) need a Revit snapshot or the models of `examples/Substation/` and are not part of this repository.
