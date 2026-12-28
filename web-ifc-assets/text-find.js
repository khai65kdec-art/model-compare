// Model Compare - search without accents: "cua" finds "Cửa", "dam" finds "Dầm" and "Đầm" (no DOM; tested in Node).

/** Lower case, without accents. The text keeps its length only roughly: use it to compare, not to cut. */
export function fold(s) {
  s = String(s ?? '');
  if (/^[\x00-\x7f]*$/.test(s)) return s.toLowerCase(); // most names, and much faster
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase();
}
/** Whether a text holds what was typed. Typed with accents: only that ("cửa" does not find "cua"); without: both. */
export function finder(query) {
  const q = String(query ?? '').trim().normalize('NFC').toLowerCase(), f = fold(q);
  if (!q) return () => true;
  const plain = f === q;
  return (text) => (plain ? fold(text) : String(text ?? '').normalize('NFC').toLowerCase()).includes(q);
}
