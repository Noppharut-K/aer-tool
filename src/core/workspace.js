import { isNumericValue, parseBdl } from './analysis.js';

export function audit(raw, map, en) {
  const f = map.fields, long = map.layout === 'long';
  const columns = long ? [f.value] : Object.keys(map.params);
  const issues = new Map();
  const units = new Map(), locations = new Map();
  const add = (key, i) => {
    if (!issues.has(key)) issues.set(key, { count: 0, examples: [] });
    const item = issues.get(key);
    item.count++;
    if (item.examples.length < 3) item.examples.push(i + 1);
  };
  const blank = v => !String(v ?? '').trim();
  function flagConflict(seen, key, value, label, i) {
    if (blank(key) || blank(value)) return;
    if (!seen.has(key)) seen.set(key, value);
    else if (seen.get(key) !== value) add(label, i);
  }
  let valid = 0;
  raw.forEach((row, i) => {
    if (blank(row[f.st])) add(en ? 'Missing station' : 'ไม่มีสถานี', i);
    if (f.year && !/^\d{4}$/.test(String(row[f.year] ?? '').trim())) add(en ? 'Check year' : 'ตรวจสอบปี', i);
    if (long && blank(row[f.paramName])) {
      add(en ? 'Missing parameter' : 'ไม่มีชื่อพารามิเตอร์', i);
      return;
    }
    if (long && f.unit) flagConflict(units, String(row[f.paramName]).trim(), String(row[f.unit] ?? '').trim(),
      en ? 'Multiple units for the same parameter. Check units before combining' : 'พารามิเตอร์เดียวกันมีหลายหน่วย ควรตรวจหน่วยก่อนรวมผล', i);
    if (f.loc && f.st) flagConflict(locations, String(row[f.st] ?? '').trim(), String(row[f.loc] ?? '').trim(),
      en ? 'Station code shared across locations. Check before comparing' : 'รหัสสถานีซ้ำข้ามพื้นที่ ควรตรวจรหัสก่อนเปรียบเทียบ', i);
    if (f.mrl && !blank(row[f.mrl]) && (!isNumericValue(row[f.mrl]) || Number(row[f.mrl]) < 0))
      add(en ? 'Invalid MRL' : 'ค่า MRL ไม่ถูกต้อง', i);
    for (const col of columns) {
      const v = row[col];
      if (blank(v)) add(en ? 'Empty readings' : 'ช่องค่าวัดว่าง', i);
      else if (!isNumericValue(v) && !parseBdl(v)) add(en ? 'Invalid readings' : 'ค่าวัดผิดรูปแบบ', i);
      else valid++;
    }
  });
  return { valid, issues: [...issues].map(([label, x]) =>
    label + ' × ' + x.count + (en ? ' · data row ' : ' · ลำดับข้อมูล ') + x.examples.join(', ')) };
}

export function snapshot(state) {
  const { rows, bdlSkipped, analyzed, cols, ...input } = state;
  return structuredClone(input);
}

export function summary(rows, skipped, en) {
  const groups = new Map();
  let pass = 0, exceed = 0;
  for (const r of rows) {
    const key = JSON.stringify([r.pk, r.unit]);
    if (!groups.has(key)) groups.set(key, { name:r.pk, unit:r.unit, n:0, sum:0, min:r.val, max:r.val, over:0, checked:0 });
    const g = groups.get(key);
    g.n++;
    g.sum += r.val;
    g.min = Math.min(g.min, r.val);
    g.max = Math.max(g.max, r.val);
    if (r.sc_status === 'exceed') { exceed++; g.over++; g.checked++; }
    if (r.sc_status === 'pass') { pass++; g.checked++; }
  }
  const unknown = rows.length - exceed - pass;
  const table = [...groups.values()].sort((a,b) => b.over - a.over).map(g =>
    [g.name, g.unit, g.n, g.min, Number((g.sum/g.n).toPrecision(6)), g.max, g.checked, g.over]);
  const header = en ? ['Parameter','Unit','N','Min','Mean','Max','Checked','Outside limits']
    : ['พารามิเตอร์','หน่วย','จำนวน','ต่ำสุด','เฉลี่ย','สูงสุด','เทียบเกณฑ์','นอกเกณฑ์'];
  const checked = exceed + pass;
  const lead = table.find(r => r[7]);
  const draft = en
    ? 'Of ' + rows.length + ' readings, ' + checked + ' were assessed against configured limits. ' + exceed + ' fell outside those limits. ' + unknown + ' had no assessment. ' + skipped + ' below-detection readings were excluded.'
      + (lead ? ' The highest count outside limits was recorded for ' + lead[0] + ' (' + lead[7] + ' of ' + lead[6] + ' assessed).' : '')
    : 'จากค่าวัดที่ใช้วิเคราะห์ ' + rows.length + ' ค่า มีการเทียบเกณฑ์ที่กำหนดไว้ ' + checked + ' ค่า พบค่านอกเกณฑ์ ' + exceed + ' ค่า และมีค่าวัดที่ไม่ได้ประเมิน ' + unknown + ' ค่า ตัดค่าต่ำกว่าขีดตรวจวัดออก ' + skipped + ' ค่า'
      + (lead ? ' พารามิเตอร์ที่พบค่านอกเกณฑ์มากที่สุดคือ ' + lead[0] + ' (' + lead[7] + ' จาก ' + lead[6] + ' ค่าที่ประเมิน)' : '');
  return { table, header, draft, pass, exceed, unknown };
}
