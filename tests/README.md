# Tests

No Revit needed. Requires Node.js 18 or later.

```
node --test tests/snapshot.test.mjs
```

Covers reading snapshot files, converting them to elements, comparing versions (moved / changed / deleted / added, duplicate ids, bad meshes, 20 000 elements).
`tests/fixtures/csharp-writer.mcsnap.json.gz` is a snapshot file written by the Revit add-in's writer; the tests read it back to check that web and add-in agree on the format.
