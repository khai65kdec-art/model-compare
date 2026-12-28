// The Excel writer keeps to Excel's own limits and says what it left out.   node tests/xlsx.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildXlsx } from '../web-ifc-assets/xlsx.js';

/** Stored (uncompressed) zip -> { name: text }; checks sizes on the way. */
async function open(blob) {
  const b = Buffer.from(await blob.arrayBuffer()), out = {};
  let p = 0;
  while (b.readUInt32LE(p) === 0x04034b50) {
    const size = b.readUInt32LE(p + 22), n = b.readUInt16LE(p + 26), name = b.toString('utf8', p + 30, p + 30 + n);
    out[name] = b.toString('utf8', p + 30 + n, p + 30 + n + size); p += 30 + n + size;
  }
  assert.equal(b.readUInt32LE(p), 0x02014b50, 'directory follows the last file');
  return out;
}
const texts = (xml) => [...xml.matchAll(/<t xml:space="preserve">([^<]*)<\/t>/g)].map((m) => m[1]);
const sheet = (rows) => ({ name: 'Data', rows, widths: [10], freeze: true, filter: true });

test('normal data is written as before, without an extra sheet', async () => {
  const f = await open(buildXlsx([sheet([['Name', 'N'], ['a<b', 3], ['x'.repeat(32767), 4]])]));
  assert.ok(!f['xl/worksheets/sheet2.xml']);
  assert.deepEqual(texts(f['xl/worksheets/sheet1.xml']).map((t) => t.length), [4, 1, 6, 32767]);
});
test('a longer text is cut to 32,767 characters, marked, and named in the last sheet', async () => {
  const rows = [['Name'], ['y'.repeat(32768)], ['short'], ['😀'.repeat(20000)]], before = rows[1][0];
  const f = await open(buildXlsx([sheet(rows)])), t = texts(f['xl/worksheets/sheet1.xml']);
  assert.equal(t[1].length, 32767); assert.match(t[1], /cut here/); assert.equal(t[2], 'short');
  assert.ok(t[3].length <= 32767); assert.ok(t[3].isWellFormed() && !t[3].includes('\ufffd'), 'no half character');
  assert.match(f['xl/worksheets/sheet2.xml'], /2 cells with a text too long/);
  assert.match(f['xl/workbook.xml'], /Not complete/);
  assert.equal(rows[1][0], before, 'the data of the page is not changed');
});
test('too many rows: the sheet ends at the limit and says how many are missing', async () => {
  const rows = [['N'], ...Array.from({ length: 25 }, (_, i) => [i + 1])];
  const f = await open(buildXlsx([{ name: 'Summary', rows: [['ok']] }, sheet(rows)], 10)), x = f['xl/worksheets/sheet2.xml'];
  assert.equal((x.match(/<row /g) || []).length, 10);
  assert.match(x, /<v>8<\/v>/); assert.doesNotMatch(x, /<v>9<\/v>/); // header + 8 + the note
  assert.match(x, /17 more rows/); assert.match(x, /autoFilter ref="A1:A10"/);
  assert.match(f['xl/workbook.xml'], /'Data'!\$A\$1:\$A\$10</);
  assert.match(f['xl/worksheets/sheet3.xml'], /17 rows at the end/);
});
test('exactly the limit is not cut', async () => {
  const f = await open(buildXlsx([sheet(Array.from({ length: 10 }, () => [1]))], 10));
  assert.ok(!f['xl/worksheets/sheet2.xml']);
});
