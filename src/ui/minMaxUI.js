/**
 * minMaxUI.js — the Min–Max table under a row of the Project / Field / Location
 * summary cards: one line per parameter, one column per unit one level down
 * (a Project's Fields, a Field's Locations, a Location's Stations), each cell
 * the lowest–highest reading there. A year picker narrows it to one year.
 * Also feeds the "Min-Max" sheet of Export Excel.
 */

import { fmtVal } from '../core/analysis.js';
import { filteredBdl } from './overviewFilter.js';
import { B, LV, NOUN, remapRows, fallbackGroups } from './locReportUI.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const blank = v => v == null || v === '—' || String(v).trim() === '';
const natural = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });

/** the unit one level down, and its name */
const SUBNAME = { proj: 'Field', field: 'Location', loc: 'Station' };
const subOf = (lv, r) => lv === 'proj' ? (blank(r.area) ? String(r.loc0) : String(r.area)) : lv === 'field' ? String(r.loc0) : String(r.st);

/* open tables and their year, per card id: Map(group → year | 'all') */
const OPEN = {};
const openMap = id => (OPEN[id] ??= new Map());
export const mmToggle = (id, g) => { const M = openMap(id); M.has(g) ? M.delete(g) : M.set(g, 'all'); };
export const mmSetYear = (id, g, y) => openMap(id).set(g, y === 'all' ? 'all' : Number(y));
export const mmIsOpen = (id, g) => openMap(id).has(g);

/** per parameter × sub-unit: { n, min, max, over, bdl } for one group's rows (year: a number or 'all') */
function mmData(id, rows, g, year) {
  const lv = LV(id);
  const inG = r => String(r.loc) === String(g) && (year === 'all' || Number(r.yr) === year);
  const mine = remapRows(id, rows).filter(inG);
  const bdl = remapRows(id, filteredBdl(B(id))).filter(inG);
  const pks = [], unit = {}, subs = new Set(), cell = new Map();
  const at = (pk, s) => { const k = pk + '\u0001' + s; if (!cell.has(k)) cell.set(k, { n: 0, min: Infinity, max: -Infinity, over: false, bdl: [] }); return cell.get(k); };
  const seePk = pk => { if (!(pk in unit)) { unit[pk] = ''; pks.push(pk); } };
  mine.forEach(r => {
    if (typeof r.val !== 'number' || !isFinite(r.val)) return;
    const s = subOf(lv, r); seePk(r.pk); subs.add(s);
    if (!unit[r.pk] && r.unit) unit[r.pk] = r.unit;
    const c = at(r.pk, s);
    c.n++; c.min = Math.min(c.min, r.val); c.max = Math.max(c.max, r.val);
    if (r.sc_status === 'exceed') c.over = true;
  });
  /* below-MRL readings left out of the maths: shown as the lab wrote them when nothing else is there */
  bdl.forEach(r => { const s = subOf(lv, r); seePk(r.pk); subs.add(s); at(r.pk, s).bdl.push(r.raw); });
  return { pks, unit, subs: [...subs].sort(natural), cell: (pk, s) => cell.get(pk + '\u0001' + s) };
}
const yearsOf = (id, rows, g) => [...new Set(remapRows(id, rows).filter(r => String(r.loc) === String(g) && r.yr != null).map(r => Number(r.yr)))].sort((a, b) => a - b);

const cellText = c => !c ? '' : c.n ? (c.min === c.max ? fmtVal(c.min) : `${fmtVal(c.min)}–${fmtVal(c.max)}`) : [...new Set(c.bdl)].join(', ');

/** the "Min–Max" button for a card row */
export function mmButtonHtml(id, L, isEN) {
  const on = mmIsOpen(id, String(L.loc));
  return `<button type="button" class="btn locsum-mmbtn${on ? ' on' : ''}" data-loc="${esc(L.loc)}" aria-expanded="${on}"
    title="${isEN ? `Lowest–highest reading of each parameter, by ${SUBNAME[LV(id)]}` : `ค่าต่ำสุด–สูงสุดของแต่ละ parameter แยกราย ${SUBNAME[LV(id)]}`}">Min–Max</button>`;
}

/** the open table under a card row ('' when closed) */
export function mmRowHtml(id, L, rows, isEN, colspan) {
  const g = String(L.loc);
  if (!rows || !mmIsOpen(id, g)) return '';
  const years = yearsOf(id, rows, g);
  let year = openMap(id).get(g);
  if (year !== 'all' && !years.includes(year)) year = 'all';
  const D = mmData(id, rows, g, year), sub = SUBNAME[LV(id)];
  const pick = `<label class="locsum-mmyr">${isEN ? 'Year' : 'ปี'}
    <select class="locsum-mmyrsel" data-loc="${esc(g)}"><option value="all"${year === 'all' ? ' selected' : ''}>${isEN ? 'All years' : 'ทุกปี'}${years.length > 1 ? ` (${years[0]}–${years[years.length - 1]})` : ''}</option>
    ${years.map(y => `<option value="${y}"${y === year ? ' selected' : ''}>${y}</option>`).join('')}</select></label>`;
  const body = !D.pks.length ? `<p class="locsum-sub">${isEN ? 'No readings.' : 'ไม่มีผลวัด'}</p>`
    : `<div class="table-scroll"><table class="locsum-mm">
      <thead><tr><th>Parameter</th><th>${isEN ? 'Unit' : 'หน่วย'}</th>${D.subs.map(s => `<th>${esc(s)}</th>`).join('')}</tr></thead>
      <tbody>${D.pks.map(pk => `<tr><th>${esc(pk)}</th><td class="locsum-mmu">${esc(D.unit[pk])}</td>${D.subs.map(s => {
        const c = D.cell(pk, s);
        const tip = !c ? '' : c.n ? `n = ${c.n}${c.bdl.length ? ` · ${isEN ? 'below MRL' : 'ต่ำกว่า MRL'} ${c.bdl.length}` : ''}` : (isEN ? 'below the MRL' : 'ต่ำกว่า MRL');
        return `<td class="${c?.over ? 'over' : !c?.n && c ? 'bdl' : ''}"${tip ? ` title="${esc(tip)}"` : ''}>${esc(cellText(c)) || '—'}</td>`;
      }).join('')}</tr>`).join('')}</tbody></table></div>`;
  return `<tr class="locsum-mmrow"><td colspan="${colspan}"><div class="locsum-mmbox">
    <div class="locsum-mmhd"><b>Min–Max · ${esc(g)}</b><span class="locsum-sub">${isEN ? `by ${sub} · red = a reading over a standard` : `แยกราย ${sub} · สีแดง = มีค่าที่เกินมาตรฐาน`}</span>${pick}</div>
    ${body}</div></td></tr>`;
}

/** Export Excel: one row per level × group × year × parameter × sub-unit (numbers stay numbers) */
export function mmSheet(t, isEN, rows) {
  const out = [];
  const H = isEN
    ? { lv: 'Level', g: 'Name', subT: 'Breakdown', sub: 'Unit name', yr: 'Year', pk: 'Parameter', unit: 'Unit', n: 'n', min: 'Min', max: 'Max', bdl: 'Below MRL (as reported)' }
    : { lv: 'ระดับ', g: 'ชื่อ', subT: 'แยกราย', sub: 'ชื่อหน่วยย่อย', yr: 'ปี', pk: 'Parameter', unit: 'หน่วย', n: 'n', min: 'Min', max: 'Max', bdl: 'ต่ำกว่า MRL (ตามที่แล็บรายงาน)' };
  ['proj', 'field', 'loc'].forEach(lv => {
    const id = lv === 'loc' ? t : `${t}@${lv}`;
    const rr = remapRows(id, rows), fb = lv === 'loc' ? new Set() : fallbackGroups(id, rows);
    const groups = [...new Set(rr.map(r => String(r.loc)))].filter(g => !fb.has(g)).sort(natural);
    groups.forEach(g => yearsOf(id, rows, g).forEach(y => {
      const D = mmData(id, rows, g, y);
      D.pks.forEach(pk => D.subs.forEach(s => {
        const c = D.cell(pk, s);
        if (!c) return;
        out.push({ [H.lv]: NOUN[lv], [H.g]: g, [H.subT]: SUBNAME[lv], [H.sub]: s, [H.yr]: y, [H.pk]: pk, [H.unit]: D.unit[pk],
          [H.n]: c.n, [H.min]: c.n ? c.min : '', [H.max]: c.n ? c.max : '', [H.bdl]: [...new Set(c.bdl)].join(', ') });
      }));
    }));
  });
  return { rows: out, cols: [10, 18, 10, 18, 8, 18, 8, 6, 10, 10, 22] };
}

