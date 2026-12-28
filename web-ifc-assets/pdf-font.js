// Model Compare - the font of the PDF reports. The fonts built into every PDF reader know Western European letters only, so
// Vietnamese and other names came out broken. Noto Sans (OFL, vendor/NotoSans-*.ttf) covers Latin with Vietnamese, Greek and
// Cyrillic; jsPDF puts only the letters that are used into the file.

const FONT = 'NotoSans';
const OTHER = { '\u2265': '>=', '\u2264': '<=', '\u2192': '->', '\u2190': '<-', '\u2260': '<>', '\u2713': 'x', '\u2610': '[ ]', '\u2611': '[x]', '\u00a0': ' ' };

/** Text as the font can draw it: letters with accents as one character (a Mac writes them as two), signs it lacks spelled out. */
export function pdfText(t) {
  if (Array.isArray(t)) return t.map(pdfText);
  return typeof t === 'string' ? t.normalize('NFC').replace(/[\u2265\u2264\u2192\u2190\u2260\u2713\u2610\u2611\u00a0]/g, (c) => OTHER[c]) : t;
}

async function base64(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const b = new Uint8Array(await r.arrayBuffer());
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
  return btoa(s);
}

/**
 * jsPDF and its table plugin with the font in place.
 * @param lib { jsPDF, autoTable }   @param urls { normal, bold } addresses of the two font files
 * @returns { newDoc(options), autoTable }
 */
export async function withFont({ jsPDF, autoTable }, urls) {
  const [normal, bold] = await Promise.all([base64(urls.normal), base64(urls.bold)]);
  return {
    newDoc(options) {
      const doc = new jsPDF(options);
      for (const [style, data] of [['normal', normal], ['bold', bold]]) {
        doc.addFileToVFS(`${FONT}-${style}.ttf`, data);
        doc.addFont(`${FONT}-${style}.ttf`, FONT, style);
      }
      doc.setFont(FONT, 'normal');
      const text = doc.text;
      doc.text = function (t, ...rest) { return text.call(this, pdfText(t), ...rest); };
      return doc;
    },
    autoTable: (doc, o) => autoTable(doc, {
      ...o,
      styles: { font: FONT, ...o.styles },
      didParseCell: (d) => { d.cell.text = pdfText(d.cell.text); o.didParseCell?.(d); }
    })
  };
}
