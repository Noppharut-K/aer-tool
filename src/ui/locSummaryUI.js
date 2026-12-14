/**
 * locSummaryUI.js — Data Overview card "Location summary" (Sediment): one
 * row per Location with its years, stations, parameters, the standards set
 * for them, and what exceeded where. Data from getLocationOverview
 * (core/report.js). The card starts folded for each file; opening it lasts until
 * another file is loaded (or the page is reloaded).
 */

import { LANG } from '../utils/lang.js';
import { getState } from '../core/state.js';
import { getLocationOverview } from '../core/report.js';
import { fmtVal } from '../core/analysis.js';
import { TYPE_CFG } from '../core/standards.js';
import { filterText, filteredBdl } from './overviewFilter.js';
import { repButtonHtml, repPrintHtml, repStatusHtml, repDoneCount, repBannerHtml, repClearBtnHtml, repCopyAllBtnHtml, saveRep, hiddenLocs, workspaceHtml, activeLoc, wireRep,
  B, LV, NOUN, remapRows, fallbackGroups } from './locReportUI.js';
import { mmButtonHtml, mmRowHtml, mmToggle, mmSetYear } from './minMaxUI.js';
import { autoSumHtml, autoText } from './autoSummaryUI.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/* card id → the data it was opened for (folded unless it matches the data loaded now) */
const OPENED = {};
const folded = id => OPENED[id] == null || OPENED[id] !== getState(B(id)).raw;
const setFolded = (id, f) => { OPENED[id] = f ? null : getState(B(id)).raw; };

export const LOCSUM_TYPES = ['sed', 'sea'];

/* Locations the user folded to one line (per tab, by name — saved with the summaries) */
const hidden = t => hiddenLocs(t);
/* the rows each card was last drawn from, for its Min–Max tables */
const ROWS = {};
const doneText = (n, m, isEN, noun = 'Location') => isEN ? `${n} of ${m} summarised` : `สรุปแล้ว ${n} จาก ${m} ${noun}`;
/* the three cards: Project and Field (Area) above the Location one */
const CARD_EL = { proj: 'projsum', field: 'fieldsum', loc: 'locsum' };
const idOf = (t, lvl) => lvl === 'loc' ? t : `${t}@${lvl}`;
/** what a Field / Project holds: its Locations, and (for a Project) its Fields */
function membersOf(rows, g) {
  const mine = rows.filter(r => String(r.loc) === String(g));
  const u = k => [...new Set(mine.map(r => r[k]).filter(v => v != null && v !== '—' && String(v).trim() !== '').map(String))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  return { locs: u('loc0'), fields: u('area') };
}

const yearsText = ys => !ys.length ? '—' : ys.length === 1 ? String(ys[0]) : ys.length === ys[ys.length - 1] - ys[0] + 1 ? ys[0] + '–' + ys[ys.length - 1] : ys.join(', ');
function stdName(s, isEN) {
  const name = [s.source, s.tier].filter(Boolean).join(' · ');
  return name || (isEN ? 'Standard (no source given)' : 'มาตรฐาน (ไม่ได้ระบุแหล่งที่มา)');
}
const limitText = (s, isEN) => (s.direction === 'min' ? (isEN ? '≥ ' : 'ไม่ต่ำกว่า ') : (isEN ? '≤ ' : 'ไม่เกิน ')) + s.value + (s.unit ? ' ' + s.unit : '');

/** "exceeds at 4 of 10 stations" for one parameter of a Location */
const exCount = (e, isEN) => isEN ? `over at ${e.stations.length} of ${e.measured} stations` : `เกิน ${e.stations.length} จาก ${e.measured} Station`;
/** short name of a standard for chips and lists: its tier (SQG / ERL …), else its source */
const shortStd = (s, isEN) => s.tier || s.source || (isEN ? 'Standard' : 'มาตรฐาน');
/** "SQG 4, ERL 2" — stations over each standard */
const byStdText = (e, isEN) => e.byStd.map(b => shortStd(b.std, isEN) + ' ' + b.n).join(', ');
/** overview of the Location summary, under the Year / Location filter */
function overviewOf(id, rows) {
  const t = B(id);
  if (LV(id) === 'loc') return getLocationOverview(t, rows, filteredBdl(t));
  const rr = remapRows(id, rows), fb = fallbackGroups(id, rows);
  /* a below-MRL reading can only add to a group the rows already have */
  const groups = new Set(rr.map(r => String(r.loc)));
  const bdl = remapRows(id, filteredBdl(t)).filter(r => groups.has(String(r.loc)));
  return getLocationOverview(t, rr, bdl).filter(L => !fb.has(String(L.loc))).map(L => ({ ...L, members: membersOf(rr, L.loc) }));
}
/** "ST-1 <0.01" — a station whose every reading of the parameter was below detection, as the lab reported it */
const bdlItem = b => b.st + ' ' + b.vals.join(' / ');
/** "96×" — a ratio for suspicious-value notes */
const times = x => (x >= 10 ? Math.round(x) : Math.round(x * 10) / 10) + (LANG === 'en' ? '×' : ' เท่า');
/** why a reading looks suspicious, e.g. "96× ERM · 210× the median" */
function suspText(s, pk, isEN) {
  return s.susp.map(q => q.kind === 'std'
    ? (isEN ? `${times(q.x)} ${shortStd(q.std, isEN)}` : `สูงกว่า ${shortStd(q.std, isEN)} ${times(q.x)}`)
    : q.kind === 'median'
      ? (isEN ? `${times(q.x)} the ${pk} median (${fmtVal(q.med)})` : `สูงกว่าค่ากลาง ${pk} ทั้งชุด (${fmtVal(q.med)}) ${times(q.x)}`)
      : (isEN ? `same value at ${q.n} stations${q.yr != null ? ' in ' + q.yr : ''} — an MRL?` : `ค่าเท่ากัน ${q.n} Station${q.yr != null ? ' ปี ' + q.yr : ''} อาจเป็นค่า MRL`)).join(' · ');
}
/** "⚠ suspicious at 2 stations — check units / lab sheet: ST-1 68.4 (96× ERM), …" */
function suspLine(e, isEN, cut) {
  const sus = e.stations.filter(s => s.susp.length);
  if (!sus.length) return '';
  /* stations with the same value and reason share one item: "ST-1, ST-2 2.00 (same value …)" */
  const groups = new Map();
  sus.forEach(s => { const k = `${fmtVal(s.val)} (${suspText(s, e.pk, isEN)})`; (groups.get(k) || groups.set(k, []).get(k)).push(s.st); });
  const items = [...groups].map(([k, sts]) => `${sts.join(', ')} ${k}`);
  const list = !cut || items.length <= cut ? items.join(', ') : items.slice(0, cut).join(', ') + ` … (+${items.length - cut})`;
  return (isEN ? `⚠ Suspicious at ${sus.length} station${sus.length > 1 ? 's' : ''} — check units / the lab sheet: ` : `⚠ ค่าน่าสงสัย ${sus.length} Station — ควรเช็กหน่วยหรือต้นฉบับจากแล็บ: `) + list;
}
/** "below detection at 2 stations: …" and "no Mercury reading at 1 station: …"
    — why "of m stations" can be less than the Location's station count */
function gapTexts(e, isEN, cut) {
  const list = (items, max) => !max || items.length <= max ? items.join(', ') : items.slice(0, max).join(', ') + ` … (+${items.length - max})`;
  const out = [];
  if (e.bdl.length) out.push((isEN ? `below the MRL (not over) at ${e.bdl.length} station${e.bdl.length > 1 ? 's' : ''}: ` : `ต่ำกว่า MRL (ไม่เกิน) ${e.bdl.length} Station: `) + list(e.bdl.map(bdlItem), cut));
  if (e.missing.length) out.push((isEN ? `no ${e.pk} reading at ${e.missing.length} station${e.missing.length > 1 ? 's' : ''}: ` : `ไม่มีข้อมูล ${e.pk} ${e.missing.length} Station: `) + list(e.missing, cut));
  return out;
}

/** Excel sheets for Export: an overview row per Location (like the card) and
    a detail table with one row per Location × parameter × exceeding station,
    so the team can sort and filter it. Values stay numbers. */
export function locSummarySheets(t, isEN, rows) {
  const list = overviewOf(t, rows);
  const H = isEN
    ? { loc: 'Location', yr: 'Years', nst: 'Stations', st: 'Station list', np: 'Parameters', ws: 'With a standard', std: 'Standards used', nex: 'Exceeding parameters', ex: 'Which parameters' }
    : { loc: 'Location', yr: 'ปี', nst: 'จำนวน Station', st: 'Station', np: 'จำนวน Parameter', ws: 'มีมาตรฐาน', std: 'มาตรฐานที่ใช้', nex: 'จำนวน Parameter ที่เกิน', ex: 'Parameter ที่เกิน' };
  const overview = list.map(L => ({
    [H.loc]: L.loc, [H.yr]: yearsText(L.years), [H.nst]: L.stations.length, [H.st]: L.stations.join(', '),
    [H.np]: L.params.length, [H.ws]: L.withStd,
    [H.std]: L.standards.map(s => stdName(s, isEN) + ' (' + s.params.length + ' parameter)').join('; ') || (isEN ? 'No standard set' : 'ยังไม่ได้ตั้งมาตรฐาน'),
    [H.nex]: L.withStd ? L.exceeding.length : '',
    [H.ex]: !L.withStd ? '' : L.exceeding.length ? L.exceeding.map(e => e.pk + ' (' + [exCount(e, isEN) + ': ' + byStdText(e, isEN), ...gapTexts(e, isEN, 0), suspLine(e, isEN, 0)].filter(Boolean).join('; ') + ')').join('; ') : (isEN ? 'None exceeded' : 'ไม่เกินมาตรฐาน'),
  }));
  const D = isEN
    ? { loc: 'Location', pk: 'Parameter', st: 'Station', val: 'Highest value', unit: 'Unit', tier: 'Highest standard exceeded', lim: 'Limit', src: 'Source', yrs: 'Years exceeded', of: 'Years sampled', sus: 'Suspicious value (check)' }
    : { loc: 'Location', pk: 'Parameter', st: 'Station', val: 'ค่าที่เกินสูงสุด', unit: 'หน่วย', tier: 'เกินมาตรฐาน (ระดับสูงสุด)', lim: 'เกณฑ์', src: 'แหล่งมาตรฐาน', yrs: 'ปีที่เกิน', of: 'ปีที่เก็บตัวอย่าง', sus: 'ค่าน่าสงสัย (ควรเช็ก)' };
  const detail = [];
  list.forEach(L => L.exceeding.forEach(e => e.stations.forEach(s => {
    const over = s.over.length ? s.over : e.stds.slice(-1);
    detail.push({
      [D.loc]: L.loc, [D.pk]: e.pk, [D.st]: s.st, [D.val]: s.val, [D.unit]: e.unit || over[0]?.unit || '',
      [D.tier]: over.map(x => shortStd(x, isEN)).join(', '),
      [D.lim]: over.map(x => shortStd(x, isEN) + ' ' + limitText(x, isEN)).join('; '),
      [D.src]: [...new Set(over.map(x => x.source).filter(Boolean))].join('; '),
      [D.yrs]: s.years.join(', '), [D.of]: yearsText(L.years),
      [D.sus]: suspText(s, e.pk, isEN),
    });
  })));
  return {
    overview, overviewCols: [14, 16, 12, 40, 14, 10, 60, 12, 40],
    detail, detailCols: [14, 18, 12, 14, 8, 16, 40, 40, 22, 16, 44],
  };
}

const TX = (isEN, lvl = 'loc') => ({
  title: lvl === 'proj' ? (isEN ? 'Summary by Project' : 'สรุประดับ Project') : lvl === 'field' ? (isEN ? 'Summary by Field' : 'สรุประดับ Field') : (isEN ? 'Summary by Location' : 'สรุปราย Location'),
  empty: isEN ? 'Nothing matches the filter — pick at least one year and one location.' : 'ไม่มีข้อมูลตามตัวกรอง — เลือกอย่างน้อย 1 ปี และ 1 Location',
  noStd: isEN ? 'No standards set yet — add them in the Standards tab to see which parameters exceed.' : 'ยังไม่ได้ตั้งมาตรฐาน — เพิ่มได้ที่แท็บ "มาตรฐานอ้างอิง" แล้วตารางนี้จะบอกว่า parameter ไหนเกินที่ Station ใด',
  legend: isEN ? 'Each station shows its worst reading and the highest standard it went over (counted once, under that standard only) · red = over the strictest tier (e.g. Critical), amber = over a lower tier (e.g. Watch) · (years) = only those years exceeded; no years means every year the Location was sampled · "of m stations" counts stations with a result for that parameter, including results below the MRL (shown as the lab reported them) · ⚠ = suspicious: 10× or more over the strictest limit or the parameter’s median, or the same round number at several stations in one year — not changed, just worth checking units and the lab sheet.' : 'แต่ละ Station แสดงค่าที่เกินมากที่สุด และมาตรฐานระดับสูงสุดที่เกิน (นับครั้งเดียว ไม่นับซ้ำในมาตรฐานระดับรอง) · สีแดง = เกินระดับสูงสุด (เช่น Critical) สีส้ม = เกินระดับรอง (เช่น Watch) · (ปี) = เกินเฉพาะปีนั้น ถ้าไม่มีวงเล็บ แปลว่าเกินทุกปีที่มีการเก็บตัวอย่างของ Location นั้น · "เกิน n จาก m Station" m นับ Station ที่มีผลวัด parameter นั้น รวมผลที่ต่ำกว่า MRL (แสดงค่าตามที่แล็บรายงาน) · ⚠ = ค่าน่าสงสัย: สูงกว่ามาตรฐานระดับสูงสุด หรือค่ากลางของ parameter นั้นทั้งชุดตั้งแต่ 10 เท่า หรือหลาย Station มีค่าเลขกลมเท่ากันในปีเดียวกัน — โปรแกรมไม่ได้แก้ค่า แค่เตือนให้เช็กหน่วยและต้นฉบับ',
});

/** The summary table, shared by the card and the PDF. `full` lists every
    station name instead of cutting the list at 8. */
function tableHtml(list, isEN, full, id) {
  const lv = LV(id);
  const rowsHtml = list.map(L => {
    const stList = !full && L.stations.length > 8 ? L.stations.slice(0, 8).join(', ') + ' …' : L.stations.join(', ');
    const stds = L.standards.length
      ? L.standards.map(s => `<div class="locsum-std"><span>${esc(stdName(s, isEN))}</span><span class="locsum-sub">${s.params.length} parameter</span></div>`).join('')
      : `<span class="locsum-sub">${isEN ? 'No standard set' : 'ยังไม่ได้ตั้งมาตรฐาน'}</span>`;
    let ex;
    if (!L.withStd) ex = `<span class="locsum-sub">—</span>`;
    else if (!L.exceeding.length) ex = `<span class="chip chip-ok">${isEN ? 'None exceeded' : 'ไม่เกินมาตรฐาน'}</span>`;
    else ex = `<div class="locsum-exn"><span class="chip chip-exceed">${isEN ? `${L.exceeding.length} parameter(s)` : `เกิน ${L.exceeding.length} parameter`}</span></div>` +
      L.exceeding.map(e => `<div class="locsum-ex"><b>${esc(e.pk)}</b> <span class="locsum-exc">${esc(exCount(e, isEN))}</span>` +
        e.byStd.map(b => `<div class="locsum-sub locsum-bystd">${esc(stdName(b.std, isEN))} ${esc(limitText(b.std, isEN))} → <b>${isEN ? `${b.n} station${b.n > 1 ? 's' : ''}` : `เกิน ${b.n} Station`}</b></div>`).join('') +
        gapTexts(e, isEN, full ? 0 : 8).map(g => `<div class="locsum-sub locsum-gap">${esc(g)}</div>`).join('') +
        (suspLine(e, isEN, full ? 0 : 4) ? `<div class="locsum-sub locsum-susp">${esc(suspLine(e, isEN, full ? 0 : 4))}</div>` : '') +
        `<div class="locsum-sts">${e.stations.map(s => { const ov = s.over.map(x => shortStd(x, isEN)).join(', ');
          const sq = s.susp.length ? suspText(s, e.pk, isEN) : '';
          return `<span class="locsum-st${s.severe ? '' : ' mild'}${sq ? ' susp' : ''}" title="${esc(s.st)} · ${fmtVal(s.val)}${e.unit ? ' ' + esc(e.unit) : ''}${ov ? ' · ' + (isEN ? 'over ' : 'เกิน ') + esc(ov) : ''}${s.years.length ? ' · ' + s.years.join(', ') : ''}${sq ? ' · ⚠ ' + esc(sq) : ''}">${sq ? '<b class="locsum-warn">⚠</b>' : ''}${esc(s.st)} <i>${fmtVal(s.val)}</i>${ov ? ` <span class="locsum-ov">${esc(ov)}</span>` : ''}${s.years.length && s.years.length < L.years.length ? ` <em>(${s.years.join(', ')})</em>` : ''}</span>`; }).join('')}</div></div>`).join('');
    const hid = !full && hidden(id).has(String(L.loc));
    /* build the workspace first: opening it sets up the first section, which the status below reports */
    const ws = !full && !hid && activeLoc(id) === L.loc ? workspaceHtml(id, list, isEN) : '';
    const cls = [L.exceeding.length ? 'row-exceed' : '', !full && activeLoc(id) === L.loc && !hid ? 'locrep-cur' : '', hid ? 'locsum-hid' : ''].filter(Boolean).join(' ');
    /* a Field / Project row names what it holds */
    const memb = !L.members ? '' : `<span class="locsum-memb">${[lv === 'proj' && L.members.fields.length ? 'Field: ' + L.members.fields.join(', ') : '', 'Location: ' + L.members.locs.join(', ')].filter(Boolean).map(esc).join('<br>')}</span>`;
    const lc = String(L.loc).length > 18 ? 'locsum-loc long' : 'locsum-loc';
    const locCell = full ? `<td class="${lc}">${esc(L.loc)}${memb}</td>`
      : `<td class="${lc}"><button type="button" class="locsum-hide" data-loc="${esc(L.loc)}" aria-expanded="${!hid}" title="${hid ? (isEN ? 'Show details' : 'แสดงรายละเอียด') : (isEN ? 'Hide details' : 'ซ่อนรายละเอียด')}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6"><polyline points="6 9 12 15 18 9"/></svg></button><span class="locsum-locname">${esc(L.loc)}</span>${memb}</td>`;
    if (hid) {
      /* folded: one line with the counts, the report status stays */
      /* each fact its own item with room around it; which parameters exceeded on a line below */
      const chip = !L.withStd ? '' : L.exceeding.length
        ? `<span class="chip chip-exceed">${isEN ? `${L.exceeding.length} exceeding` : `เกิน ${L.exceeding.length} parameter`}</span>`
        : `<span class="chip chip-ok">${isEN ? 'None exceeded' : 'ไม่เกินมาตรฐาน'}</span>`;
      const exList = L.withStd && L.exceeding.length ? `<div class="locsum-foldex">${esc(L.exceeding.map(e => e.pk).join(', '))}</div>` : '';
      return `<tr class="${cls}">${locCell}
        <td class="locsum-yr" data-label="${isEN ? 'Year' : 'ปี'}">${esc(yearsText(L.years))}</td>
        <td colspan="4" class="locsum-fold"><div class="locsum-foldline"><span>${L.stations.length} Station</span><span>${L.params.length} Parameter</span>${chip}</div>${exList}</td>
        <td class="locrep-cell"><div class="locsum-btns">${repButtonHtml(id, L, isEN)}${mmButtonHtml(id, L, isEN)}</div>${repStatusHtml(id, L, isEN)}</td></tr>${mmRowHtml(id, L, ROWS[id], isEN, 7)}`;
    }
    return `<tr${cls ? ` class="${cls}"` : ''}>
      ${locCell}
      <td class="locsum-yr" data-label="${isEN ? 'Year' : 'ปี'}">${esc(yearsText(L.years))}</td>
      <td class="locsum-n" data-label="Station">${L.stations.length}<div class="locsum-sub" title="${esc(L.stations.join(', '))}">${esc(stList)}</div></td>
      <td class="locsum-n" data-label="Parameter">${L.params.length}<div class="locsum-sub">${isEN ? `${L.withStd} with a standard` : `มีมาตรฐาน ${L.withStd}`}</div></td>
      <td class="locsum-stdc" data-label="${isEN ? 'Standards used' : 'มาตรฐานที่ใช้'}">${stds}</td>
      <td class="locsum-exc-col">${ex}</td>
      ${full ? '' : `<td class="locrep-cell"><div class="locsum-btns">${repButtonHtml(id, L, isEN)}${mmButtonHtml(id, L, isEN)}</div>${repStatusHtml(id, L, isEN)}</td>`}
    </tr>${full ? repPrintHtml(id, L, isEN, 6) : autoSumHtml(id, L, ROWS[id], isEN, 7) + mmRowHtml(id, L, ROWS[id], isEN, 7) + (ws ? `<tr class="locrep-row"><td colspan="7">${ws}</td></tr>` : '')}`;
  }).join('');
  return `<table class="report-table locsum-table">
    <thead><tr><th>${NOUN[lv]}</th><th>${isEN ? 'Year' : 'ปี'}</th><th>Station</th><th>Parameter</th><th>${isEN ? 'Standards used' : 'มาตรฐานที่ใช้'}</th><th>${isEN ? 'Exceeding (station · value)' : 'เกินมาตรฐาน (Station · ค่า)'}</th>${full ? '' : `<th>${isEN ? 'Report' : 'รายงาน'}</th>`}</tr></thead>
    <tbody>${rowsHtml}</tbody>
  </table>`;
}

// Replacing the table resets its horizontal scroll. Keep the initiating control
// at the same viewport height even if an earlier location's editor disappears.
function redrawInPlace(el, render, control) {
  const shell = el.closest('.module-shell');
  const top = shell?.scrollTop;
  const scroller = '.locsum-body > .table-scroll';
  const left = el.querySelector(scroller)?.scrollLeft ?? 0;
  const y = control?.getBoundingClientRect().top;
  const focused = control === document.activeElement;
  const selector = ['.locrep-open', '.locsum-mmbtn', '.locsum-hide', '.locsum-hideall',
    '.locsum-mmyrsel', '.locrep-switch select'].find(s => control?.matches(s));
  render();
  const table = el.querySelector(scroller);
  if (table) table.scrollLeft = left;
  const next = selector && [...el.querySelectorAll(selector)].find(n => n.dataset.loc === control.dataset.loc);
  if (next && focused) next.focus({ preventScroll: true });
  if (shell) {
    if (next) shell.scrollTop += next.getBoundingClientRect().top - y;
    else shell.scrollTop = top;
  }
}

export function renderLocSummary(t, rows, lvl = 'loc') {
  const id = idOf(t, lvl), noun = NOUN[lvl];
  const el = document.getElementById(`${t}-${CARD_EL[lvl]}`);
  if (!el) return;
  const state = getState(t);
  if (!LOCSUM_TYPES.includes(t) || !state.analyzed || !state.rows.length) { el.innerHTML = ''; return; }
  const isEN = LANG === 'en';
  const T = TX(isEN, lvl);
  const list = overviewOf(id, rows);
  if (!list.length && lvl !== 'loc') { el.innerHTML = ''; return; } // no Field / Project in this file (or none under the filter)
  if (!list.length) {
    el.innerHTML = `<div class="locsum"><div class="locsum-hd"><b>${T.title}</b>
      <span class="locsum-meta">${T.empty}</span></div></div>`;
    return;
  }
  const isFolded = folded(id);
  const nEx = list.filter(L => L.exceeding.length).length;
  const anyStd = list.some(L => L.withStd);

  ROWS[id] = rows;
  const tbl = tableHtml(list, isEN, false, id); // first: it sets up an opened workspace, which the header counts
  const head = `<div class="locsum-hd">
      <button type="button" class="locsum-toggle" aria-expanded="${!isFolded}">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><polyline points="6 9 12 15 18 9"/></svg>
        <b>${T.title}</b>
      </button>
      <span class="locsum-meta">${list.length} ${noun}${anyStd ? ' · ' + (isEN ? `${nEx} with exceedances` : `เกินมาตรฐาน ${nEx} ${noun}`) : ''} · <span class="locrep-total">${doneText(repDoneCount(id, list), list.length, isEN, noun)}</span></span>
      ${repCopyAllBtnHtml(id, isEN)}${repClearBtnHtml(id, isEN)}
      <button type="button" class="btn locsum-hideall">${list.every(L => hidden(id).has(String(L.loc))) ? (isEN ? 'Show all' : 'แสดงทั้งหมด') : (isEN ? 'Hide all' : 'ซ่อนทั้งหมด')}</button>
      <button type="button" class="btn locsum-pdf" title="${isEN ? 'Print this summary or save it as PDF (A4 landscape)' : 'พิมพ์หรือบันทึกสรุปนี้เป็น PDF (A4 แนวนอน)'}">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><path d="M12 18v-6"/><polyline points="9 15 12 18 15 15"/></svg>PDF</button>
    </div>`;

  el.innerHTML = `<div class="locsum${isFolded ? ' folded' : ''}">${head}${repBannerHtml(id, isEN)}
    <div class="locsum-body">${anyStd ? '' : `<p class="locsum-note">${T.noStd}</p>`}
      <div class="table-scroll">${tbl}</div>
      ${anyStd ? `<p class="locsum-legend">${T.legend}</p>` : ''}
    </div></div>`;

  el.querySelector('.locsum-toggle').addEventListener('click', () => {
    const nowFolded = !el.querySelector('.locsum').classList.contains('folded');
    setFolded(id, nowFolded);
    el.querySelector('.locsum').classList.toggle('folded', nowFolded);
    el.querySelector('.locsum-toggle').setAttribute('aria-expanded', String(!nowFolded));
  });
  el.querySelector('.locsum-pdf').addEventListener('click', () => printLocSummary(t, rows, lvl));
  el.querySelector('.locsum-hideall').addEventListener('click', e => {
    const H = hidden(id), all = list.every(L => H.has(String(L.loc)));
    list.forEach(L => all ? H.delete(String(L.loc)) : H.add(String(L.loc)));
    if (all) setFolded(id, false); // "Show all" on a folded card opens the card too
    el._rerender(e.currentTarget);
  });
  /* hide / show one Location (wired once; the card is redrawn) */
  if (!el.dataset.hideWired) {
    el.dataset.hideWired = '1';
    el.addEventListener('click', e => {
      const ac = e.target.closest('.locsum-autocopy');
      if (ac) {
        const done = ok => { ac.textContent = ok ? (LANG === 'en' ? 'Copied ✓' : 'คัดลอกแล้ว ✓') : (LANG === 'en' ? 'Copy failed' : 'คัดลอกไม่ได้'); setTimeout(() => { ac.textContent = LANG === 'en' ? 'Copy' : 'คัดลอก'; }, 1600); };
        const txt = autoText(id, ac.dataset.loc);
        /* fallback for browsers / frames that block the clipboard API */
        const legacy = () => { const ta = document.createElement('textarea'); ta.value = txt; ta.style.cssText = 'position:fixed;opacity:0;top:0;left:0';
          document.body.appendChild(ta); ta.select(); let ok = false; try { ok = document.execCommand('copy'); } catch { ok = false; } ta.remove(); done(ok); };
        navigator.clipboard?.writeText ? navigator.clipboard.writeText(txt).then(() => done(true), legacy) : legacy();
        return;
      }
      const mm = e.target.closest('.locsum-mmbtn');
      if (mm) { mmToggle(id, mm.dataset.loc); el._rerender(mm); return; }
      const b = e.target.closest('.locsum-hide');
      if (b) { const H = hidden(id); H.has(b.dataset.loc) ? H.delete(b.dataset.loc) : H.add(b.dataset.loc); el._rerender(b); return; }
      /* "Summarise" on a folded Location opens it first (capture: runs before the workspace handler) */
      const o = e.target.closest('.locrep-open');
      if (o && hidden(id).delete(o.dataset.loc) && activeLoc(id) === o.dataset.loc) {
        /* folded while being summarised: just unfold, keep the workspace open */
        e.stopPropagation(); el._rerender(o);
      }
    }, true);
  }
  if (!el.dataset.mmWired) {
    el.dataset.mmWired = '1';
    el.addEventListener('change', e => {
      const s = e.target.closest('.locsum-mmyrsel');
      if (s) { mmSetYear(id, s.dataset.loc, s.value); el._rerender(s); }
    });
  }
  el._rerender = control => redrawInPlace(el, () => renderLocSummary(t, rows, lvl), control);
  wireRep(id, el, list, el._rerender, n => doneText(n, list.length, isEN, noun));
  saveRep(id);
}

/* ── PDF: a standalone A4-landscape page printed from a hidden iframe, so the
   browser's "Save as PDF" gets just this summary (real text, Thai fonts),
   always light, with the chip colours kept. ── */
const PRINT_CSS = `
@page{size:A4 landscape;margin:10mm 10mm 12mm;}
*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact;}
html,body{margin:0;background:#fff;color:#1a1d27;font-family:'Sarabun',sans-serif;font-size:12px;}
body.en{font-family:'IBM Plex Sans','Sarabun',sans-serif;}
.pd-head{display:flex;justify-content:space-between;align-items:flex-end;gap:16px;border-bottom:2px solid #0d7a52;padding-bottom:6px;margin-bottom:8px;}
.pd-title{font-size:18px;font-weight:700;margin:0;color:#1a1d27;}
.pd-title span{color:#0d7a52;}
.pd-meta{font-size:11px;color:#6b7080;text-align:right;line-height:1.5;}
.pd-kpi{font-size:11.5px;color:#3a3d4d;margin:0 0 6px;}
table{width:100%;border-collapse:collapse;table-layout:auto;}
thead{display:table-header-group;}
th{text-align:left;font-size:11.5px;font-weight:700;color:#1a1d27;padding:5px 8px;border-bottom:1.5px solid #c8ccd6;background:#f4f5f7;}
td{vertical-align:top;padding:6px 8px;border-bottom:1px solid #e2e4ea;line-height:1.4;color:#3a3d4d;}
tr{break-inside:avoid;page-break-inside:avoid;}
tr.row-exceed td:first-child{box-shadow:inset 3px 0 0 #c41a1a;}
.locsum-loc{font-weight:700;color:#1a1d27;max-width:60mm;overflow-wrap:break-word;}
.locsum-yr{white-space:nowrap;}
.locsum-memb{display:block;font-size:10.5px;font-weight:400;color:#6b7080;white-space:normal;}
.locsum-n{color:#1a1d27;font-variant-numeric:tabular-nums;width:1%;}
.locsum-n .locsum-sub{min-width:90px;max-width:150px;}
.locsum-stdc{min-width:150px;max-width:190px;}
.locsum-sub{display:block;font-size:10.5px;color:#6b7080;font-weight:400;}
.locsum-std{display:flex;flex-direction:column;margin-bottom:3px;}
.locsum-std span:first-child{color:#1a1d27;}
.chip{display:inline-flex;align-items:center;gap:4px;font-size:10.5px;font-weight:600;padding:2px 8px;border-radius:999px;white-space:nowrap;}
.chip::before{content:'';width:5px;height:5px;border-radius:50%;background:currentColor;}
.chip-ok{background:#e8f5f0;color:#0d7a52;}
.chip-exceed{background:#fdeaea;color:#c41a1a;}
.locsum-exn{margin-bottom:4px;}
.locsum-ex{margin-bottom:6px;break-inside:avoid;}
.locsum-ex b{color:#1a1d27;}
.locsum-exc{font-size:10.5px;font-weight:600;color:#c41a1a;margin-left:3px;}
.locsum-bystd b{font-weight:600;color:#1a1d27;}
.locsum-gap{font-style:italic;}
.locsum-susp{color:#8a5a00;font-weight:600;}
.locsum-st.susp{box-shadow:inset 0 0 0 1.2px currentColor;}
.locsum-warn{margin-right:3px;font-weight:700;}
tr.locrep-row td{background:#f7f8fa;}
.locrep-print{padding:2px 0 4px;}
.locrep-print>b{display:block;font-size:12px;margin-bottom:4px;color:#1a1d27;}
.locrep-psec{margin:4px 0 8px;}
.locrep-psec>i{display:block;font-style:normal;font-weight:600;font-size:11px;color:#3a3d4d;margin-bottom:2px;}
.locrep-n{font-weight:400;color:#6b7080;}
.locrep-out{border-collapse:collapse;font-size:11px;margin:0 0 6px;width:auto;}
.locrep-out th{font-size:10.5px;font-weight:700;color:#6b7080;background:none;padding:2px 10px 2px 0;border-bottom:1px solid #e2e4ea;}
.locrep-out td{padding:2px 10px 2px 0;border-bottom:1px solid #eceef2;}
.locrep-exg{display:block;font-size:9.5px;color:#6b7080;} .locrep-exg.on{color:#c41a1a;font-weight:700;}
.locrep-out .up{color:#c41a1a;} .locrep-out .dn{color:#0d7a52;} .locrep-out .eq{color:#6b7080;}
.locrep-para{font-size:12px;line-height:1.7;color:#1a1d27;}
.locrep-para+.locrep-para{margin-top:4px;}
.locrep-offs{display:flex;flex-wrap:wrap;gap:1px 12px;}
.locrep-more{display:none;}
.locrep-cnt{display:block;font-size:10.5px;font-weight:600;color:#3a3d4d;}
.locrep-cnt .up{color:#c41a1a;} .locrep-cnt .dn{color:#0d7a52;}

.locsum-sts{display:flex;flex-wrap:wrap;gap:3px;margin-top:3px;}
.locsum-st{font-size:10.5px;background:#fdeaea;color:#c41a1a;border-radius:5px;padding:0 6px;white-space:nowrap;}
.locsum-st i{font-style:normal;font-weight:700;}
.locsum-st.mild{background:#fff3e0;color:#b35c00;}
.locsum-st em{font-style:normal;opacity:.75;}
.locsum-ov{font-size:9.5px;font-weight:600;opacity:.85;}
.pd-note,.pd-legend{font-size:10.5px;color:#6b7080;margin:8px 0 0;line-height:1.5;}
`;

export function printLocSummary(t, rows, lvl = 'loc') {
  const isEN = LANG === 'en';
  const T = TX(isEN, lvl), id = idOf(t, lvl), noun = NOUN[lvl];
  const list = overviewOf(id, rows);
  if (!list.length) return;
  const nEx = list.filter(L => L.exceeding.length).length;
  const anyStd = list.some(L => L.withStd);
  const typeName = TYPE_CFG[t]?.name || t;
  const fileName = document.getElementById(`${t}-file-name`)?.textContent.trim() || '';
  const flt = filterText(t, isEN);
  const today = new Date().toISOString().slice(0, 10);
  const docTitle = `${typeName}_${T.title.replace(/\s+/g, '_')}_${today}`;
  const html = `<!doctype html><html lang="${isEN ? 'en' : 'th'}"><head><meta charset="utf-8"><title>${esc(docTitle)}</title>
    <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Sarabun:wght@400;600;700&family=IBM+Plex+Sans:wght@400;600;700&display=swap">
    <style>${PRINT_CSS}</style></head><body class="${isEN ? 'en' : ''}">
    <div class="pd-head">
      <h1 class="pd-title">${T.title} <span>· ${esc(typeName)}</span></h1>
      <div class="pd-meta">${fileName ? esc(fileName) + '<br>' : ''}${flt ? esc(flt) + '<br>' : ''}${isEN ? 'Printed' : 'พิมพ์เมื่อ'} ${today}</div>
    </div>
    <p class="pd-kpi">${list.length} ${noun}${anyStd ? ' · ' + (isEN ? `${nEx} with exceedances` : `เกินมาตรฐาน ${nEx} ${noun}`) : ''}</p>
    ${anyStd ? '' : `<p class="pd-note">${T.noStd}</p>`}
    ${tableHtml(list, isEN, true, id)}
    ${anyStd ? `<p class="pd-legend">${T.legend}</p>` : ''}
  </body></html>`;

  document.getElementById('locsum-print-frame')?.remove();
  const fr = document.createElement('iframe');
  fr.id = 'locsum-print-frame';
  fr.setAttribute('aria-hidden', 'true');
  fr.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;';
  document.body.appendChild(fr);
  const doc = fr.contentDocument;
  doc.open(); doc.write(html); doc.close();
  const oldTitle = document.title;
  const go = () => {
    /* Chrome names the PDF after the top page's title */
    document.title = docTitle;
    const restore = () => { document.title = oldTitle; };
    fr.contentWindow.addEventListener('afterprint', restore, { once: true });
    fr.contentWindow.focus();
    fr.contentWindow.print();
    setTimeout(restore, 1000);
  };
  /* wait for the web fonts (Thai) so the PDF does not fall back to a system font */
  const ready = () => (doc.fonts && doc.fonts.ready ? doc.fonts.ready : Promise.resolve());
  const timeout = new Promise(r => setTimeout(r, 2500));
  const onLoad = new Promise(r => { if (doc.readyState === 'complete') r(); else fr.addEventListener('load', r, { once: true }); });
  onLoad.then(() => Promise.race([ready(), timeout])).then(go);
}
