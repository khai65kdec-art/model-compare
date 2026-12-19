# Tests

No Revit needed.

- `node --test tests/snapshot.test.mjs` : reading snapshot files, converting them to elements, comparing versions (moved / changed / deleted / added, duplicate ids, bad meshes, 20 000 elements).
- `tests/csharp` : runs the add-in's real snapshot writer, list, file lookup and the real bridge HTTP server (including path traversal and foreign origins) against Nice3point reference assemblies:

```
cd tests/csharp
dotnet build -c Release -o out
dotnet out/SnapshotTests.dll /tmp/mc-appdata /tmp/mc-out
```

`tests/fixtures/csharp-writer.mcsnap.json.gz` is a file written by that C# writer; the Node tests read it back.
What these tests cannot cover: the calls into Revit itself (collecting elements, geometry, Sync events). Those are checked by hand with `docs/KIEM_THU_SNAPSHOT.md`.
