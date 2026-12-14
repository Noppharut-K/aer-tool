export function readRows(xlsx, name, buffer) {
  const csv = /\.csv$/i.test(name);
  const book = csv
    ? xlsx.read(new TextDecoder().decode(buffer), { type: 'string', raw: true })
    : xlsx.read(buffer, { type: 'array' });
  const sheet = book.Sheets[book.SheetNames[0]];
  return sheet ? xlsx.utils.sheet_to_json(sheet, { blankrows: false }) : [];
}

// Combined AER workbooks may contain the same parameter in water and sediment
// with incompatible units. Only split a fully identified, mixed source.
export function moduleRows(rows, tab) {
  const field = Object.keys(rows[0] ?? {}).find(k => k.trim().toLowerCase() === 'envi_index');
  const target = {sea:'seawater', sed:'sediment'}[tab];
  if (!field || !target) return rows;
  const selected = [];
  for (const row of rows) {
    const kind = String(row[field] ?? '').trim().toLowerCase();
    if (kind !== 'seawater' && kind !== 'sediment') return rows;
    if (kind === target) selected.push(row);
  }
  return selected.length && selected.length < rows.length ? selected : rows;
}

export function progressLabel(state, en) {
  if (!state.raw.length) return '';
  const stage = state.analyzed ? (en ? 'Analyzed' : 'วิเคราะห์แล้ว')
    : state.colMap ? (en ? 'Ready to analyze' : 'พร้อมวิเคราะห์')
    : (en ? 'Map columns' : 'รอจับคู่คอลัมน์');
  return stage + ' · ' + state.raw.length.toLocaleString('en-US') + (en ? (state.raw.length === 1 ? ' row' : ' rows') : ' แถว');
}
