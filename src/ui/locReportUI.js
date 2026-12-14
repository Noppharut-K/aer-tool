/**
 * locReportUI.js — the report workspace of the Location summary card.
 * Each Location row has a "สรุป" button; it makes that Location the one
 * being summarised and opens the workspace in a row right under it — row
 * and workspace share one blue frame, headed "กำลังสรุป · Location: X", so
 * it is always clear what the paragraphs are about. One Location at a time. The workspace is a stack of sections the user adds
 * with "+ เพิ่มการสรุป":
 *  - compare with reference / baseline stations picked from the data,
 *  - change across a span of years,
 *  - by any other column of the data (Distance, Direction, Area …).
 * Each section writes a neutral paragraph; copy and PDF take them in order.
 * Uses rows under the Project pick only — years and locations outside the
 * Year / Location filter stay available, since comparisons need them.
 * Settings are kept per tab × Location and saved in this browser
 * (localStorage), keyed by the file's Location names; opening that file again
 * brings them back with a "keep / start over" banner. Picks that no longer
 * exist in the data (a Location, station, year or column) are dropped.
 */

import { LANG } from '../utils/lang.js';
import { scheduleSave } from './recovery.js';
import { fmtVal } from '../core/analysis.js';
import {
  stationMeans, locYears, stationsByLoc, compareRef, compareYears, refParagraph, yearParagraph,
  exceedParagraph, exceedYearsParagraph, compareByColumn, columnParagraph, exceedByGroup, columnExceedParagraph,
} from '../core/locReport.js';
import { getLocationOverview } from '../core/report.js';
import { projectRows, projectBdl } from './overviewFilter.js';
import { getState, getStandardsFor, getColMap, getParamCols, getColVal } from '../core/state.js';
import { TYPE_CFG } from '../core/standards.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const natural = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
const REF_NAME = /base|ref|control|อ้างอิง|ควบคุม/i;
const NOT_A_GROUP = /date|วันที่|time|เวลา|remark|หมายเหตุ|note|sample.?id|lab/i;

/* ── levels ──────────────────────────────────────────────
   Every function here takes an id: 'sed' for the Location card, 'sed@field'
   (Field = the Area column) or 'sed@proj' for the cards above it. Those read
   the same rows with Location swapped for the Field / Project name (the real
   Location stays in loc0), so the whole workspace works on any level. Rows
   with no Field / Project keep their Location name: they are not listed in the
   card but stay pickable as references (e.g. Baseline). */
export const B = id => String(id).split('@')[0];
export const LV = id => String(id).split('@')[1] || 'loc';
const GKEY = { field: 'area', proj: 'proj' };
const blank = v => v == null || v === '—' || String(v).trim() === '';
const REMAP = new Map(); // id → WeakMap(source rows → mapped rows)
/** rows of a level: loc = Field / Project (fallback: the Location), loc0 = the Location;
    a station name used in two Locations of one group gets "Location · " in front */
export function remapRows(id, rows) {
  const k = GKEY[LV(id)];
  if (!k || !rows) return rows;
  let wm = REMAP.get(id);
  if (!wm) REMAP.set(id, wm = new WeakMap());
  if (wm.has(rows)) return wm.get(rows);
  const key = r => blank(r[k]) ? String(r.loc) : String(r[k]);
  const seen = new Map(); // group|st → Set(loc)
  rows.forEach(r => { const g = key(r) + '|' + r.st; if (!seen.has(g)) seen.set(g, new Set()); seen.get(g).add(String(r.loc)); });
  const out = rows.map(r => {
    const g = key(r), dup = seen.get(g + '|' + r.st).size > 1;
    return { ...r, loc: g, loc0: r.loc, fb: blank(r[k]), st: dup ? `${r.loc} · ${r.st}` : r.st };
  });
  wm.set(rows, out);
  return out;
}
/** groups that exist only as a fallback (no Field / Project value) — kept out of the card's list */
export function fallbackGroups(id, rows) {
  const real = new Set(), fb = new Set();
  remapRows(id, rows).forEach(r => (r.fb ? fb : real).add(String(r.loc)));
  return new Set([...fb].filter(g => !real.has(g)));
}
const rowsOf = id => remapRows(id, projectRows(B(id)));
const bdlOf = id => remapRows(id, projectBdl(B(id)));
export const NOUN = { loc: 'Location', field: 'Field', proj: 'Project' };
/* the unit one level down: a Field is compared Location by Location, a Project Field by Field */
const SUB = { field: { k: 'loc0', name: 'Location' }, proj: { k: 'area', name: 'Field' } };

/* per card id: { active: loc | null, cfg: Map(loc → { secs: [...], pdf }), shown: Set(loc) (rows start folded),
   list, raw, sig, banner: { n, at } | null, last (saved JSON), rerender } */
const REP = {};
const rep = t => {
  const R = (REP[t] ??= { active: null, cfg: new Map(), shown: new Set(), list: [], raw: null, sig: null, banner: null, last: '' });
  /* a new file: start from what was saved for it, else from nothing. A re-run of
     the same file (e.g. a new MRL choice) keeps the workspace and its picks. */
  const st = getState(B(t));
  if (R.raw !== st.raw && st.rows.length) {
    R.raw = st.raw; R.active = null; R.cfg.clear(); R.shown.clear(); R.banner = null;
    R.sig = t + '-' + hash([...new Set(remapRows(t, st.rows).map(r => String(r.loc)))].sort(natural).join('|'));
    load(t, R);
  }
  return R;
};
export const activeLoc = t => rep(t).active;
/** Locations folded to one line in the card (kept with the summaries). Every row starts
    folded; only the ones the user opened are kept (as `shown`), so this is a view of that. */
export const hiddenLocs = t => {
  const S = rep(t).shown;
  return { has: loc => !S.has(loc), add: loc => S.delete(loc), delete: loc => { const was = !S.has(loc); S.add(loc); return was; } };
};

/* ── saved in this browser ─────────────────────────────── */
const STORE = 'aer-locrep-', KEEP_FILES = 20;
const hash = str => { let h = 5381; for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };
const bodyOf = R => JSON.stringify({ cfg: [...R.cfg].map(([loc, c]) => [loc, { secs: c.secs, pdf: c.pdf }]), shown: [...R.shown] },
  (k, v) => k.startsWith('_') ? undefined : v); // _open / _numeric are view state

function load(t, R) {
  const summaries = getState(B(t)).locationSummaries;
  let data = summaries[t];
  // Older projects have only the local browser cache. Once opened, include
  // this card in the project snapshot so named copies can diverge safely.
  if (data === undefined) {
    try { data = JSON.parse(localStorage.getItem(STORE + R.sig) || 'null'); } catch (e) { /* storage unavailable */ }
    summaries[t] = data ?? null;
  }
  if (!data || !Array.isArray(data.cfg)) { R.last = bodyOf(R); return; }
  /* keep only what still exists in this data */
  const rows = remapRows(t, getState(B(t)).rows), cols = groupColumns(t);
  const stOf = new Map(), yrOf = new Map();
  rows.forEach(r => {
    const k = String(r.loc);
    if (!stOf.has(k)) { stOf.set(k, new Set()); yrOf.set(k, new Set()); }
    stOf.get(k).add(String(r.st));
    if (r.yr != null) yrOf.get(k).add(Number(r.yr));
  });
  data.cfg.forEach(([loc, c]) => {
    if (!stOf.has(String(loc)) || !c || !Array.isArray(c.secs)) return;
    const years = [...yrOf.get(String(loc))].sort((a, b) => a - b), last = years[years.length - 1] ?? null;
    const secs = c.secs.filter(sec => sec && (sec.kind === 'ref' || sec.kind === 'yr' || (sec.kind === 'col' && (sec.between === 'loc' || cols.includes(sec.col))))).map(sec => {
      if (sec.kind === 'ref') {
        sec.refSel = (sec.refSel || []).filter(x => x && stOf.has(String(x.loc)) && (!x.st || stOf.get(String(x.loc)).has(String(x.st))));
        if (!sec.refSel.length) sec.refSel.push({ loc: '', st: '' });
      }
      if (sec.yr != null && !years.includes(sec.yr)) sec.yr = last;
      if (sec.kind === 'yr') {
        if (!years.includes(sec.start)) sec.start = years.length >= 3 ? years[years.length - 3] : years[0] ?? null;
        sec.n = Math.max(2, Math.min(sec.n || 2, years.length - Math.max(0, years.indexOf(sec.start))));
      }
      return sec;
    });
    R.cfg.set(loc, { secs, pdf: c.pdf !== false });
  });
  (data.shown || []).forEach(loc => { if (stOf.has(String(loc))) R.shown.add(String(loc)); });
  const n = [...R.cfg.values()].filter(c => c.secs.length).length;
  /* only saved summaries are worth asking about; rows left open just come back open */
  if (n) R.banner = { n, at: data.at };
  R.last = bodyOf(R);
}

/** write this tab's summaries to the browser when they changed (nothing saved = key removed) */
export function saveRep(t) {
  const R = REP[t];
  if (!R || !R.sig) return;
  const body = bodyOf(R);
  if (body === R.last) return;
  R.last = body;
  const savedCard = { at: Date.now(), ...JSON.parse(body) };
  getState(B(t)).locationSummaries[t] = savedCard;
  scheduleSave(B(t));
  try {
    if (!R.cfg.size && !R.shown.size) { localStorage.removeItem(STORE + R.sig); return; }
    localStorage.setItem(STORE + R.sig, JSON.stringify(savedCard));
    /* keep the newest few files only */
    const saved = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(STORE)) { let at = 0; try { at = JSON.parse(localStorage.getItem(k)).at || 0; } catch (e) { /* drop it */ } saved.push({ k, at }); }
    }
    saved.sort((a, b) => b.at - a.at).slice(KEEP_FILES).forEach(x => localStorage.removeItem(x.k));
  } catch (e) { /* private mode / full: work without saving */ }
}

function clearAll(t) {
  const R = rep(t);
  R.cfg.clear(); R.shown.clear(); R.active = null; R.banner = null;
  saveRep(t);
}

/** "พบการสรุปเดิมของไฟล์นี้ …" (after a reload) and the clear-all confirm bar */
export function repBannerHtml(t, isEN) {
  const R = rep(t), T = TX(isEN);
  const when = R.banner?.at ? new Date(R.banner.at).toLocaleString(isEN ? 'en-GB' : 'th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
  const banner = !R.banner ? '' : `<div class="locrep-banner" role="status">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><polyline points="3 3 3 8 8 8"/><polyline points="12 7 12 12 15 14"/></svg>
      <span class="locrep-btxt">${T.found(R.banner.n, when)}<small>${T.foundHint}</small></span>
      <button type="button" class="btn locrep-keep">${T.keep}</button><button type="button" class="btn locrep-fresh">${T.fresh}</button></div>`;
  const n = [...R.cfg.values()].filter(c => c.secs.length).length;
  return banner + `<div class="locrep-confirm" hidden>
      <span>${T.clearAsk(n)}</span>
      <button type="button" class="btn locrep-clear-yes">${T.clearYes}</button><button type="button" class="btn locrep-clear-no">${T.cancel}</button></div>`;
}
/** text of every summarised Location in card order: "Location: X", then its paragraphs */
function allText(t, isEN) {
  const R = rep(t);
  const parts = R.list.filter(L => R.cfg.get(L.loc)?.secs.length).map(L => {
    const txt = allResults(t, L, isEN).map(r => r.text).filter(Boolean);
    return txt.length ? `Location: ${L.loc}\n\n${txt.join('\n\n')}` : '';
  }).filter(Boolean);
  return { n: parts.length, text: parts.join('\n\n\n') };
}
/** the copy-everything button for the card header ('' until some Location has text) */
export function repCopyAllBtnHtml(t, isEN) {
  return allText(t, isEN).n ? `<button type="button" class="btn locrep-copyall">${TX(isEN).copyAll}</button>` : '';
}

/** Excel sheets for Export: the paragraphs (one row each) and the comparison tables stacked */
export function repSheets(t, isEN) {
  const R = rep(t), T = TX(isEN);
  const H = isEN ? { lvl: 'Level', loc: 'Name', no: 'No.', sec: 'Section', para: 'Paragraph', text: 'Summary text', ed: 'Edited by user' }
    : { lvl: 'ระดับ', loc: 'ชื่อ', no: 'ลำดับ', sec: 'หัวข้อ', para: 'ย่อหน้า', text: 'ข้อความสรุป', ed: 'แก้ไขเอง' };
  const noun = NOUN[LV(t)];
  const text = [], tables = [];
  const cellText = td => {
    const spans = td.querySelectorAll('.locrep-offs > span');
    if (!spans.length) return td.textContent.replace(/\s+/g, ' ').trim();
    const cnt = td.querySelector('.locrep-cnt');
    return (cnt ? cnt.textContent.replace(/\s+/g, ' ').trim() + ': ' : '') + [...spans].map(x => x.textContent.trim()).join('; ');
  };
  R.list.filter(L => R.cfg.get(L.loc)?.secs.length).forEach(L => {
    allResults(t, L, isEN).forEach((r, i) => {
      if (!r.text) return;
      const title = secTitle(r.sec, T);
      r.text.split(/\n\s*\n/).filter(p => p.trim()).forEach((p, j) => text.push({ [H.lvl]: noun, [H.loc]: L.loc, [H.no]: i + 1, [H.sec]: title, [H.para]: j + 1, [H.text]: p.trim(), [H.ed]: r.edited ? (isEN ? 'yes' : 'ใช่') : '' }));
      if (!r.table) return;
      const doc = new DOMParser().parseFromString(r.table, 'text/html');
      tables.push([`${noun}: ${L.loc} · ${i + 1}. ${title}`]);
      doc.querySelectorAll('tr').forEach(tr => tables.push([...tr.children].map(cellText)));
      tables.push([]);
    });
  });
  return { text, textCols: [10, 14, 6, 30, 8, 120, 10], tables, tablesCols: [30, 22, 22, 60] };
}

/** the clear-all button for the card header ('' when there is nothing to clear) */
export function repClearBtnHtml(t, isEN) {
  const R = rep(t);
  if (!R.cfg.size && !R.shown.size) return '';
  return `<button type="button" class="btn locrep-clearall">${TX(isEN).clearAll}</button>`;
}

/** columns of the file that can group stations: not a parameter, not Location / Station / Year / Project / coordinates */
export function groupColumns(t) {
  t = B(t);
  const st = getState(B(t)), map = getColMap(B(t));
  if (!map) return [];
  const used = new Set([...getParamCols(B(t)), ...['loc', 'st', 'year', 'project', 'utmN', 'utmE', 'paramName', 'value', 'unit', 'mrl'].map(k => map.fields?.[k]).filter(Boolean)]);
  return st.cols.filter(c => !used.has(c) && !NOT_A_GROUP.test(c)).filter(c => {
    const v = new Set(st.raw.map(r => r[c]).filter(x => x != null && String(x).trim() !== '').map(x => String(x).trim()));
    return v.size >= 2 && v.size <= Math.max(12, st.raw.length / 2);
  });
}

function newSec(kind, L, sm, col) {
  const years = locYears(sm, L.loc);
  const yr = years[years.length - 1] ?? null;
  const scope = L.exceeding.length ? 'ex' : 'all';
  if (kind === 'ref') {
    /* first guess at the references: a whole Location named like Baseline / REF / Control,
       or single stations named that way. Each pick is { loc, st } — st '' = every station there. */
    const refSel = stationsByLoc(sm).filter(g => g.loc !== L.loc)
      .flatMap(g => REF_NAME.test(String(g.loc)) ? [{ loc: g.loc, st: '' }] : g.stations.filter(st => REF_NAME.test(String(st))).map(st => ({ loc: g.loc, st })));
    return { kind, refSel: refSel.length ? refSel : [{ loc: '', st: '' }], thr: 10, yr, refYr: 'same', basis: 'mean', scope, pct: 20 };
  }
  if (kind === 'yr') return { kind, start: years.length >= 3 ? years[years.length - 3] : years[0] ?? null, n: Math.min(3, years.length), scope, pct: 10 };
  return { kind: 'col', col, yr, scope, pct: 20, thr: 10 };
}
/** the Area column, when the file has one that can group stations */
const areaCol = t => { const c = getColVal(B(t), 'area'); return c && groupColumns(t).includes(c) ? c : null; };
/* "compare between": a Project's Fields (between: true, the Area column) or a Field's Locations (between: 'loc') */
const betweenSec = (t, L, sm) => LV(t) === 'field' ? { ...newSec('col', L, sm, 'Location'), between: 'loc' }
  : LV(t) === 'proj' && areaCol(t) ? { ...newSec('col', L, sm, areaCol(t)), between: true } : null;
const BETWEEN = { loc: 'Location', true: 'Field' };
function firstSec(t, L, sm) {
  return betweenSec(t, L, sm) || newSec('ref', L, sm);
}
function cfgOf(t, L, sm) {
  const R = rep(t);
  if (!R.cfg.has(L.loc)) R.cfg.set(L.loc, { secs: [firstSec(t, L, sm)], pdf: true });
  return R.cfg.get(L.loc);
}
/** every parameter with data at this Location */
const locPks = (L, sm) => [...new Set(sm.filter(x => x.loc === L.loc).map(x => x.pk))].sort(natural);
/** the parameters a section covers: over a standard / all / the user's own pick */
const pksFor = (L, sec, sm) => {
  if (sec.scope === 'pick') { const have = new Set(locPks(L, sm)); return (sec.pks || []).filter(pk => have.has(pk)).sort(natural); }
  return sec.scope === 'ex' && L.exceeding.length ? L.exceeding.map(e => e.pk) : locPks(L, sm);
};
const spanYears = (years, sec) => { const i = Math.max(0, years.indexOf(sec.start)); return years.slice(i, i + Math.max(2, sec.n)); };

/** the picks expanded to stations: groups for the wording, refs for the maths */
function refGroups(sec, sm) {
  const byLoc = new Map(stationsByLoc(sm).map(g => [String(g.loc), g.stations]));
  const groups = sec.refSel.filter(x => x.loc !== '' && byLoc.has(String(x.loc)))
    .map(x => ({ loc: x.loc, st: x.st || null, stations: x.st ? [x.st] : byLoc.get(String(x.loc)) }));
  return { groups, refs: [...new Set(groups.flatMap(g => g.stations))] };
}

const tierName = s => s.tier || s.source || '';
/** one year's exceedances at this Location, per parameter that has a standard */
/** which way a parameter's standards go: 'max', 'min' (e.g. DO) or 'both' (a range such as pH) */
const stdDir = (t, pk) => { const d = new Set(getStandardsFor(B(t), pk).map(s => s.direction === 'min' ? 'min' : 'max')); return d.size > 1 ? 'both' : d.has('min') ? 'min' : 'max'; };
function exceedItems(t, L, yr, pks, mapRow = r => r) {
  const rows = rowsOf(t).filter(r => r.loc === L.loc && r.yr === yr).map(mapRow);
  const bdl = bdlOf(t).filter(r => r.loc === L.loc && r.yr === yr).map(mapRow);
  const ov = getLocationOverview(B(t), rows, bdl)[0];
  return pks.filter(pk => getStandardsFor(B(t), pk).length).map(pk => {
    const e = ov?.exceeding.find(x => x.pk === pk);
    const measured = new Set([...rows, ...bdl].filter(r => r.pk === pk && r.st != null).map(r => r.st));
    const exSt = new Set(e ? e.stations.map(s => s.st) : []);
    return {
      pk, dir: stdDir(t, pk), unit: e?.unit || rows.find(r => r.pk === pk)?.unit || '', m: measured.size,
      ex: e ? e.stations.map(s => ({ st: s.st, val: s.val, tier: s.over.map(tierName).join(', ') })) : [],
      byStd: e ? e.byStd.map(b => ({ name: tierName(b.std), n: b.n })) : [],
      ok: [...measured].filter(st => !exSt.has(st)).sort(natural),
    };
  }).filter(it => it.m);
}

const TX = isEN => ({
  open: isEN ? 'Summarise' : 'สรุป',
  on: isEN ? 'Summarising' : 'กำลังสรุป',
  title: isEN ? 'Report summary' : 'สรุปรายงาน',
  now: n => isEN ? `Summarising · ${n}:` : `กำลังสรุป · ${n}:`,
  switchLoc: n => isEN ? `Switch ${n}` : `เปลี่ยน ${n}`,
  kBetween: (u = 'Field') => isEN ? `Compare the ${u}s` : `เทียบระหว่าง ${u}`,
  closeWs: isEN ? 'Close' : 'ปิด',
  kRef: isEN ? 'Compare with reference / baseline' : 'เทียบ Reference / Baseline',
  kYr: isEN ? 'Change over the years' : 'เปรียบเทียบรายปี',
  kCol: c => (isEN ? 'By column: ' : 'ตามคอลัมน์: ') + c,
  tagNum: isEN ? 'numbers' : 'ตัวเลข',
  tagGrp: isEN ? 'groups' : 'กลุ่ม',
  addSec: isEN ? 'Add a summary' : 'เพิ่มการสรุป',
  addPick: isEN ? '— choose —' : '— เลือกชนิด —',
  addBtn: isEN ? 'Add' : 'เพิ่ม',
  addErr: isEN ? 'Choose what to add first.' : 'เลือกชนิดของการสรุปก่อน',
  byCols: isEN ? 'By a column of your data' : 'ตามคอลัมน์ในข้อมูล',
  noCols: isEN ? '(no other columns in this file)' : '(ไฟล์นี้ไม่มีคอลัมน์อื่นให้เลือก)',
  delSec: isEN ? 'Remove' : 'ลบ',
  empty: isEN ? 'No summary yet — add one below.' : 'ยังไม่มีหัวข้อสรุป — เพิ่มได้ด้านล่าง',
  refs: isEN ? 'Reference (from your data): type to search, or pick a Location then a station' : 'อ้างอิง (เลือกจากข้อมูลที่ใส่เข้ามา): พิมพ์ค้นหา หรือเลือก Location แล้วเลือก Station',
  pickLoc: isEN ? '— Location —' : '— เลือก Location —',
  allSt: n => isEN ? `All stations (${n})` : `ทุก Station (${n})`,
  addRef: isEN ? '+ Add a Location / station' : '+ เพิ่ม Location / Station อ้างอิง',
  search: isEN ? 'Search a station / Location…' : 'พิมพ์ค้นหา Station / Location…',
  wholeLoc: isEN ? 'all stations' : 'ทุก Station',
  noMatch: isEN ? 'No match' : 'ไม่พบ',
  delRef: isEN ? 'Remove' : 'ลบ',
  thr: isEN ? 'Write as a count when stations that differ / exceed are more than' : 'สรุปเป็นจำนวน เมื่อ Station ที่ต่าง/เกินเกณฑ์ มีมากกว่า',
  yr: loc => (isEN ? 'Year of ' : 'ปีของ ') + loc,
  year: isEN ? 'Year' : 'ปี',
  col: isEN ? 'Column' : 'คอลัมน์',
  refYr: isEN ? 'Reference year' : 'ปีของ Station อ้างอิง',
  sameYr: isEN ? 'Same year (else what it has)' : 'ปีเดียวกัน (ถ้าไม่มี ใช้ปีที่มี)',
  allYr: isEN ? 'Mean of all years' : 'เฉลี่ยทุกปี',
  basis: isEN ? 'Compare by' : 'เทียบแบบ',
  bMean: (n = 'Location') => isEN ? `${n} mean` : `ค่าเฉลี่ยของ ${n}`,
  bLoc: (u = 'Location') => isEN ? `Each ${u} (mention only those that differ)` : `ราย ${u} (กล่าวถึงเฉพาะที่ต่างมาก)`,
  bSt: isEN ? 'Each station (mention only those that differ)' : 'ราย Station (กล่าวถึงเฉพาะที่ต่างมาก)',
  scope: 'Parameter',
  sEx: isEN ? 'Only those over a standard' : 'เฉพาะที่เกินมาตรฐาน',
  sAll: isEN ? 'All' : 'ทั้งหมด',
  sPick: isEN ? 'Choose…' : 'เลือกเอง…',
  pkN: (n, m) => isEN ? `${n} of ${m} chosen` : `เลือก ${n} จาก ${m}`,
  pkAll: isEN ? 'Select all' : 'เลือกทั้งหมด',
  pkOver: isEN ? 'Only those over a standard' : 'เฉพาะที่เกิน',
  pkNone: isEN ? 'Clear' : 'ล้าง',
  pkQ: isEN ? 'Search parameter…' : 'ค้นหา parameter…',
  pkEx: isEN ? 'over' : 'เกิน',
  pkZero: isEN ? 'Choose at least one parameter.' : 'เลือก parameter อย่างน้อย 1 รายการ',
  pctRef: isEN ? 'Similar when within ±' : 'ถือว่าใกล้เคียงเมื่อต่างไม่เกิน ±',
  pctYr: isEN ? 'Unchanged when within ±' : 'ถือว่าใกล้เคียงเมื่อเปลี่ยนไม่เกิน ±',
  start: isEN ? 'Start year' : 'เริ่มปี',
  nYr: isEN ? 'Number of years' : 'จำนวนปี',
  numHint: isEN ? 'Numbers: ordered by value — does it rise or fall along it?' : 'คอลัมน์ตัวเลข: เรียงตามค่า แล้วดูว่าเพิ่มหรือลดตามคอลัมน์นี้',
  grpHint: isEN ? 'Groups: compares the mean of each group' : 'คอลัมน์กลุ่ม: เทียบค่าเฉลี่ยของแต่ละกลุ่ม',
  pickRef: isEN ? 'Pick at least one reference station.' : 'เลือก Station อ้างอิงอย่างน้อย 1 Station',
  fewYr: isEN ? 'This Location has data for only one year.' : 'Location นี้มีข้อมูลปีเดียว เปรียบเทียบรายปีไม่ได้',
  noCol: isEN ? 'This column has no values for this Location and year.' : 'คอลัมน์นี้ไม่มีค่าสำหรับ Location และปีนี้',
  copy: isEN ? 'Copy all sections' : 'คัดลอกทุกหัวข้อ',
  copied: isEN ? 'Copied' : 'คัดลอกแล้ว',
  inPdf: isEN ? 'Include in PDF' : 'ใส่ใน PDF',
  thLoc: (loc, y) => `${loc} ${y}`,
  thRef: isEN ? 'Reference' : 'อ้างอิง',
  thRes: isEN ? 'Result' : 'ผล',
  thOff: (p, u = 'Station') => isEN ? `${u}s off by > ${p}%` : `${u} ที่ต่างเกิน ${p}%`,
  thChg: isEN ? 'Change' : 'เปลี่ยนแปลง',
  thPat: isEN ? 'Pattern' : 'รูปแบบ',
  pat: { dec: isEN ? 'falls along it' : 'ลดลงตามคอลัมน์', inc: isEN ? 'rises along it' : 'เพิ่มขึ้นตามคอลัมน์', flat: isEN ? 'similar' : 'ใกล้เคียงกัน', none: isEN ? 'no clear pattern' : 'ไม่มีรูปแบบชัดเจน', spread: isEN ? 'differs by group' : 'ต่างกันตามกลุ่ม' },
  mean: isEN ? ' (mean)' : ' (เฉลี่ย)',
  none: isEN ? 'none' : 'ไม่มี',
  nHi: n => isEN ? `higher ${n}` : `สูงกว่า ${n}`,
  nLo: n => isEN ? `lower ${n}` : `ต่ำกว่า ${n}`,
  ofN: (n, m, u = 'Station') => isEN ? `(${n} of ${m} ${u.toLowerCase()}s)` : `(${n} จาก ${m} ${u})`,
  more: n => isEN ? `+ ${n} more` : `+ อีก ${n} Station`,
  less: isEN ? '− Show fewer' : '− ย่อ',
  found: (n, when) => isEN ? `Saved summaries found for this file · ${n} Location${n === 1 ? '' : 's'}${when ? ' · last saved ' + when : ''}` : `พบการสรุปเดิมของไฟล์นี้ · ${n} Location${when ? ' · บันทึกล่าสุด ' + when : ''}`,
  foundHint: isEN ? 'Left alone, they stay.' : 'ถ้าไม่กดอะไร จะใช้ค่าเดิมต่อ',
  keep: isEN ? 'Keep' : 'ใช้ต่อ',
  fresh: isEN ? 'Start over' : 'เริ่มใหม่',
  clearAll: isEN ? 'Clear all summaries' : 'ล้างการสรุปทั้งหมด',
  clearAsk: n => isEN ? `Clear the summaries of ${n} Location${n === 1 ? '' : 's'}? This can't be undone (your data stays).` : `ล้างหัวข้อสรุปของทั้ง ${n} Location? ย้อนกลับไม่ได้ (ข้อมูลไม่หาย)`,
  clearYes: isEN ? 'Clear' : 'ล้างเลย',
  cancel: isEN ? 'Cancel' : 'ยกเลิก',
  exG: (n, m, dir) => isEN ? `${dir === 'min' ? 'under' : dir === 'both' ? 'outside' : 'over'} ${n}/${m}` : `${dir === 'min' ? 'ต่ำกว่า' : dir === 'both' ? 'นอกเกณฑ์' : 'เกิน'} ${n}/${m}`,
  eOpen: isEN ? 'Edit text' : 'แก้ไขข้อความ',
  eSave: isEN ? 'Save' : 'บันทึก',
  eHint: isEN ? 'A blank line starts a new paragraph.' : 'เว้นบรรทัดว่าง = ขึ้นย่อหน้าใหม่',
  edited: isEN ? 'Edited by you' : 'แก้ไขเองแล้ว',
  eRevert: isEN ? 'Back to automatic text' : 'กลับเป็นข้อความอัตโนมัติ',
  eStale: isEN ? 'Settings changed after your edit — the automatic text now differs.' : 'ตั้งค่าเปลี่ยนหลังแก้ไข — ข้อความอัตโนมัติตอนนี้ต่างจากที่แก้ไว้',
  copyAll: isEN ? 'Copy every Location' : 'คัดลอกสรุปทุก Location',
  copiedN: n => isEN ? `Copied (${n} Location${n === 1 ? '' : 's'})` : `คัดลอกแล้ว (${n} Location)`,
  resetLoc: loc => isEN ? `Start over for ${loc}` : `เริ่มใหม่เฉพาะ ${loc}`,
  resetAsk: loc => isEN ? `Start ${loc} over? Its sections go back to the default (compare with Baseline). Other Locations stay.` : `เริ่มใหม่เฉพาะ ${loc}? หัวข้อจะกลับเป็นค่าเริ่มต้น (เทียบ Baseline 1 หัวข้อ) · Location อื่นไม่โดน`,
  notYet: isEN ? 'Not summarised' : 'ยังไม่สรุป',
  doneN: n => isEN ? `${n} summar${n > 1 ? 'ies' : 'y'}` : `สรุปแล้ว ${n} หัวข้อ`,
  noText: isEN ? 'incomplete' : 'ยังไม่ครบ',
  short: s => s.kind === 'ref' ? 'Baseline / REF' : s.kind === 'yr' ? (isEN ? 'Years' : 'รายปี') : s.between ? (isEN ? `Between ${BETWEEN[s.between]}s` : `ระหว่าง ${BETWEEN[s.between]}`) : s.col,
});
const secTitle = (s, T) => s.kind === 'ref' ? T.kRef : s.kind === 'yr' ? T.kYr : s.between ? T.kBetween(BETWEEN[s.between]) : T.kCol(s.col);

const relCls = r => !r ? '' : r.kind === 'hi' ? 'up' : r.kind === 'lo' ? 'dn' : 'eq';
function relTxt(r, isEN) {
  if (!r) return '—';
  if (r.kind === 'eq') return (isEN ? 'similar ' : 'ใกล้เคียง ') + `(${r.p >= 0 ? '+' : ''}${Math.round(r.p)}%)`;
  const by = r.kind === 'hi' && r.ratio >= 2 && r.ratio !== Infinity ? (isEN ? `${r.ratio.toFixed(1)}×` : `${r.ratio.toFixed(1)} เท่า`) : `${Math.round(Math.abs(r.p))}%`;
  return (r.kind === 'hi' ? (isEN ? 'higher ' : 'สูงกว่า ') : (isEN ? 'lower ' : 'ต่ำกว่า ')) + by;
}
const paras = text => text.split(/\n\s*\n/).filter(p => p.trim()).map(p => `<div class="locrep-para">${esc(p)}</div>`).join('');

/** the user's own wording wins over the generated text (copy, PDF, Excel all take it);
    `stale` = the settings changed since, so the generated text is no longer what was edited */
function withEdit(sec, r) {
  if (r.table == null || sec.edit == null) return { ...r, auto: r.text };
  return { ...r, auto: r.text, text: sec.edit, html: r.table + paras(sec.edit), edited: true, stale: sec.editBase !== r.text };
}

/** the result block of a section: table, then the text with "edit" / "back to automatic" */
function resHtml(sec, r, T) {
  if (r.table == null) return r.html;
  if (sec._editing) {
    const rows = Math.min(16, Math.max(4, Math.ceil(r.text.length / 95) + r.text.split('\n').length));
    return r.table + `<div class="locrep-edit"><textarea class="locrep-ta" rows="${rows}" aria-label="${T.eOpen}">${esc(r.text)}</textarea>
      <div class="locrep-ebar"><button type="button" class="btn locrep-esave">${T.eSave}</button><button type="button" class="btn locrep-ecancel">${T.cancel}</button><span class="locrep-ehint">${T.eHint}</span></div></div>`;
  }
  return r.table + paras(r.text) + `<div class="locrep-ebar">
      ${r.edited ? `<span class="locrep-etag">${T.edited}</span>` : ''}
      <button type="button" class="btn locrep-eopen">${T.eOpen}</button>
      ${r.edited ? `<button type="button" class="btn locrep-erevert">${T.eRevert}</button>` : ''}
      ${r.stale ? `<span class="locrep-estale">${T.eStale}</span>` : ''}</div>`;
}

/** one section's result: table + paragraph(s) */
function secResult(t, L, sec, isEN, sm) {
  const T = TX(isEN);
  const pks = pksFor(L, sec, sm);
  if (!pks.length) return { html: `<p class="locrep-err">${T.pkZero}</p>`, text: '' };
  if (sec.kind === 'ref') {
    const { groups, refs } = refGroups(sec, sm);
    if (!refs.length) return { html: `<p class="locrep-err">${T.pickRef}</p>`, text: '' };
    /* in a Field, "per station" becomes "per Location"; in a Project, "per Field" —
       its rows count as one unit per Location / Field */
    const sub = SUB[LV(t)];
    if (sub && sec.basis === 'station') sec.basis = 'loc';
    const unitOfRow = r => blank(r[sub?.k]) ? r.loc0 : r[sub.k];
    const smA = sub && sec.basis === 'loc' ? stationMeans(rowsOf(t).map(r => r.loc === L.loc ? { ...r, st: unitOfRow(r) } : r)) : sm;
    const nSt = new Set(rowsOf(t).filter(r => r.loc === L.loc && r.yr === sec.yr && pks.includes(r.pk)).map(r => r.st)).size;
    const c = { ...sec, refs, refGroups: groups, pks, unit: sub?.name, nSt };
    const res = compareRef(smA, L.loc, c);
    const exItems = exceedItems(t, L, sec.yr, pks);
    let ex = exceedParagraph(sec.yr, exItems, sec.thr, isEN);
    if (sub) {
      /* a Field: the standards paragraph is split by its Locations (named when few);
         a Project: by its Fields, counts only */
      const byU = new Map();
      [...rowsOf(t), ...bdlOf(t)].forEach(r => {
        if (r.loc !== L.loc || r.yr !== sec.yr || r.st == null) return;
        const u = String(unitOfRow(r));
        if (!byU.has(u)) byU.set(u, new Set());
        byU.get(u).add(r.st);
      });
      if (byU.size > 1) ex = columnExceedParagraph(sec.yr, sub.name, exceedByGroup([...byU].sort((a, b) => natural(a[0], b[0])).map(([label, stations]) => ({ label, stations })), exItems), sec.thr, isEN, true, LV(t) === 'proj' ? 'none' : 'group');
    }
    const text = [refParagraph(B(t), L.loc, c, res, isEN), ex].filter(Boolean).join('\n\n');
    const unitN = sec.basis === 'loc' ? sub?.name || 'Location' : 'Station';
    const table = sec.basis === 'station' || sec.basis === 'loc'
      ? `<table class="locrep-out"><tr><th>Parameter</th><th>${T.thRef}${T.mean}</th><th>${T.thOff(sec.pct, unitN)}</th></tr>${res.rows.map(r => {
          const off = r.stations.filter(s => s.rel && s.rel.kind !== 'eq');
          /* long lists fold to the first few, with a +/− button (kept open per parameter across redraws) */
          const open = sec._open?.has(r.pk), FEW = 6, nHi = off.filter(s => s.rel.kind === 'hi').length, nLo = off.length - nHi;
          const counts = `<span class="locrep-cnt">${[nHi ? `<span class="up">${T.nHi(nHi)}</span>` : '', nLo ? `<span class="dn">${T.nLo(nLo)}</span>` : ''].filter(Boolean).join(' · ')} ${T.ofN(off.length, r.stations.length, unitN)}</span>`;
          const more = off.length > FEW ? `<button type="button" class="locrep-more" data-pk="${esc(r.pk)}" aria-expanded="${!!open}">${open ? T.less : T.more(off.length - FEW)}</button>` : '';
          return `<tr><td>${esc(r.pk)}</td><td>${r.b == null ? '—' : fmtVal(r.b) + (r.unit ? ' ' + esc(r.unit) : '')}</td><td>${off.length
            ? `${counts}<div class="locrep-offs${open ? ' open' : ''}">${off.map((s, j) => `<span class="${relCls(s.rel)}${j >= FEW ? ' x-more' : ''}">${esc(s.st)} ${fmtVal(s.val)} · ${esc(relTxt(s.rel, isEN))}</span>`).join('')}${more}</div>`
            : `<span class="eq">${T.none} (${r.stations.length} Station)</span>`}</td></tr>`; }).join('')}</table>`
      : `<table class="locrep-out"><tr><th>Parameter</th><th>${esc(T.thLoc(L.loc, sec.yr))}${T.mean}</th><th>${T.thRef}${T.mean}</th><th>${T.thRes}</th></tr>${res.rows.map(r =>
          `<tr><td>${esc(r.pk)}</td><td>${fmtVal(r.a)}${r.unit && r.a != null ? ' ' + esc(r.unit) : ''}</td><td>${fmtVal(r.b)}${r.unit && r.b != null ? ' ' + esc(r.unit) : ''}</td><td class="${relCls(r.rel)}">${esc(relTxt(r.rel, isEN))}</td></tr>`).join('')}</table>`;
    return { html: table + paras(text), text, table };
  }
  if (sec.kind === 'yr') {
    const years = spanYears(locYears(sm, L.loc), sec);
    if (years.length < 2) return { html: `<p class="locrep-err">${T.fewYr}</p>`, text: '' };
    const c = { years, pks, pct: sec.pct };
    const res = compareYears(sm, L.loc, c);
    const exItems = pks.filter(pk => getStandardsFor(B(t), pk).length).map(pk => ({
      pk, dir: stdDir(t, pk), per: years.map(yr => { const it = exceedItems(t, L, yr, [pk])[0]; return { yr, n: it ? it.ex.length : 0, m: it ? it.m : 0 }; }),
    }));
    const text = [yearParagraph(B(t), L.loc, c, res, isEN), exceedYearsParagraph(years, exItems, isEN)].filter(Boolean).join('\n\n');
    const table = `<table class="locrep-out"><tr><th>Parameter</th>${years.map(y => `<th>${y}</th>`).join('')}<th>${T.thChg} (${years[0]}→${years[years.length - 1]})</th></tr>${res.map(r =>
      `<tr><td>${esc(r.pk)}${r.unit ? ` <span class="locsum-sub" style="display:inline">${esc(r.unit)}</span>` : ''}</td>${years.map(y => `<td>${fmtVal(r.by[y])}</td>`).join('')}<td class="${relCls(r.rel)}">${r.rel ? (r.rel.kind === 'eq' ? (isEN ? 'similar ' : 'ใกล้เคียง ') : r.rel.kind === 'hi' ? (isEN ? 'up ' : 'เพิ่มขึ้น ') : (isEN ? 'down ' : 'ลดลง ')) + `${r.rel.p >= 0 ? '+' : ''}${Math.round(r.rel.p)}%` : '—'}</td></tr>`).join('')}</table>`;
    return { html: table + paras(text), text, table };
  }
  /* by column: the station's value of that column in the chosen year */
  const cell = r => sec.between === 'loc' ? r.loc0 : r.src?.[sec.col];
  const here = rowsOf(t).filter(r => r.loc === L.loc && r.yr === sec.yr && r.st != null);
  /* a column that changes within a station (Seawater depth: Surface / 20m / Bottom …) groups the
     readings, not the stations: each station × value becomes its own unit ("ST-01\u0002Bottom") */
  const seen = new Map();
  here.forEach(r => { const v = cell(r); if (v == null || String(v).trim() === '') return; (seen.get(r.st) || seen.set(r.st, new Set()).get(r.st)).add(String(v).trim()); });
  const perRow = !sec.between && [...seen.values()].some(s => s.size > 1);
  const unitKey = r => perRow ? `${r.st}\u0002${String(cell(r) ?? '').trim()}` : r.st;
  const realSt = k => String(k).split('\u0002')[0];
  const stGroup = new Map();
  here.forEach(r => { const v = cell(r), k = unitKey(r); if (stGroup.has(k) || v == null || String(v).trim() === '') return; stGroup.set(k, v); });
  if (!stGroup.size) return { html: `<p class="locrep-err">${T.noCol}</p>`, text: '' };
  const smC = perRow ? stationMeans(rowsOf(t).map(r => r.loc === L.loc && r.yr === sec.yr ? { ...r, st: unitKey(r) } : r)) : sm;
  const order = perRow ? [...new Set(here.map(r => String(cell(r) ?? '').trim()))] : null;
  const res = compareByColumn(smC, L.loc, stGroup, { col: sec.col, yr: sec.yr, pks, pct: sec.pct, text: !!sec.between, order });
  sec._numeric = res.numeric;
  /* like every section: what went over a standard that year — here split by the column's groups,
     with the Baseline count rule (up to thr % of the Location's stations are named) */
  if (sec.thr == null) sec.thr = 10;
  const byGroup = exceedByGroup(res.groups, exceedItems(t, L, sec.yr, pks, perRow ? r => ({ ...r, st: unitKey(r) }) : undefined));
  /* named stations read as the station itself (the group already says which depth) */
  if (perRow) byGroup.forEach(it => it.per.forEach(p => { p.ex = p.ex.map(x => ({ ...x, st: realSt(x.st) })); }));
  const exOf = new Map(byGroup.map(it => [it.pk, new Map(it.per.map(p => [p.label, { ...p, dir: it.dir }]))]));
  const colName = sec.between ? BETWEEN[sec.between] : sec.col;
  const names = LV(t) === 'proj' ? 'none' : LV(t) === 'field' ? 'group' : 'station';
  const text = [columnParagraph(B(t), L.loc, { col: colName, yr: sec.yr, unit: sec.between ? colName : null }, res, isEN), columnExceedParagraph(sec.yr, colName, byGroup, sec.thr, isEN, !!sec.between, names)].filter(Boolean).join('\n\n');
  const patCls = p => p === 'dec' ? 'dn' : p === 'inc' ? 'up' : 'eq';
  const table = `<table class="locrep-out"><tr><th>Parameter</th>${res.groups.map(g => `<th>${esc(g.label)} <span class="locrep-n">(${g.stations.size})</span></th>`).join('')}<th>${T.thPat}</th></tr>${res.rows.map(r =>
    `<tr><td>${esc(r.pk)}${r.unit ? ` <span class="locsum-sub" style="display:inline">${esc(r.unit)}</span>` : ''}</td>${r.by.map((v, gi) => { const p = exOf.get(r.pk)?.get(res.groups[gi].label);
      return `<td>${fmtVal(v)}${p ? ` <span class="locrep-exg${p.n ? ' on' : ''}">${T.exG(p.n, p.m, p.dir)}</span>` : ''}</td>`; }).join('')}<td class="${patCls(r.pattern)}">${r.pattern ? T.pat[r.pattern] : '—'}</td></tr>`).join('')}</table>`;
  return { html: table + paras(text), text, table };
}

/** every section of a Location, in order — for copy and PDF */
function allResults(t, L, isEN) {
  const sm = stationMeans(rowsOf(t));
  const cfg = cfgOf(t, L, sm);
  return cfg.secs.map(sec => ({ sec, ...withEdit(sec, secResult(t, L, sec, isEN, sm)) }));
}

function secHtml(t, L, sec, i, isEN, sm) {
  const T = TX(isEN);
  const years = locYears(sm, L.loc);
  const allYears = [...new Set(sm.map(x => x.yr).filter(y => y != null))].sort((a, b) => a - b);
  const opt = (v, label, cur) => `<option value="${esc(v)}"${String(v) === String(cur) ? ' selected' : ''}>${esc(label)}</option>`;
  const sel = (k, opts) => `<select class="locrep-in" data-k="${k}">${opts}</select>`;
  const field = (label, ctl) => `<label class="locrep-f"><span>${label}</span>${ctl}</label>`;
  const pct = (label, k, max) => field(label, `<span class="locrep-pct"><input type="number" class="locrep-in" data-k="${k}" min="0" max="${max}" step="1" value="${sec[k]}"> %</span>`);
  /* Parameter: over a standard / all / choose — "choose" opens a checklist */
  const all = locPks(L, sm), exSet = new Set(L.exceeding.map(e => e.pk));
  const chosen = new Set(sec.scope === 'pick' ? sec.pks || [] : []);
  const pickList = sec.scope !== 'pick' ? '' : `<details class="locrep-pk"><summary>${T.pkN(all.filter(pk => chosen.has(pk)).length, all.length)}</summary>
      <div class="locrep-pkpop">
        ${all.length > 8 ? `<input type="search" class="locrep-pkq" placeholder="${T.pkQ}" autocomplete="off">` : ''}
        <div class="locrep-pkacts"><button type="button" data-pk="all">${T.pkAll}</button>${exSet.size ? `<button type="button" data-pk="ex">${T.pkOver}</button>` : ''}<button type="button" data-pk="none">${T.pkNone}</button></div>
        <div class="locrep-pklist">${all.map(pk => `<label><input type="checkbox" class="locrep-pkcb" value="${esc(pk)}"${chosen.has(pk) ? ' checked' : ''}> <span>${esc(pk)}</span>${exSet.has(pk) ? ` <em>${T.pkEx}</em>` : ''}</label>`).join('')}</div>
      </div></details>`;
  /* a div, not a label: the checklist holds labels of its own */
  const scope = `<div class="locrep-f"><span>${T.scope}</span><span class="locrep-scope">${sel('scope', opt('ex', T.sEx, sec.scope) + opt('all', T.sAll, sec.scope) + opt('pick', T.sPick, sec.scope)).replace('<select ', `<select aria-label="${T.scope}" `)}${pickList}</span></div>`;
  const r = withEdit(sec, secResult(t, L, sec, isEN, sm));
  let ctl;
  if (sec.kind === 'ref') {
    const groups = stationsByLoc(sm);
    ctl = `<div class="locrep-lbl">${T.refs}</div><div class="locrep-refs">${sec.refSel.map((x, j) => {
        const g = groups.find(g => String(g.loc) === String(x.loc));
        return `<div class="locrep-refrow">
          <div class="locrep-find"><input type="search" class="locrep-q" data-i="${j}" placeholder="${T.search}" autocomplete="off" aria-label="${T.search}"><div class="locrep-hits" role="listbox" hidden></div></div>
          <select class="locrep-in" data-k="refLoc" data-i="${j}" aria-label="Location">${opt('', T.pickLoc, x.loc)}${groups.filter(g => g.loc !== L.loc).map(g => opt(g.loc, g.loc, x.loc)).join('')}</select>
          <select class="locrep-in" data-k="refSt" data-i="${j}" aria-label="Station"${g ? '' : ' disabled'}>${g ? opt('', T.allSt(g.stations.length), x.st) + g.stations.map(st => opt(st, st, x.st)).join('') : opt('', '—', '')}</select>
          <button type="button" class="locrep-del" data-i="${j}" aria-label="${T.delRef}" title="${T.delRef}">×</button></div>`;
      }).join('')}<button type="button" class="locrep-add">${T.addRef}</button></div>
      <div class="locrep-ctls">
        ${field(esc(T.yr(L.loc)), sel('yr', years.map(y => opt(y, y, sec.yr)).join('')))}
        ${field(T.refYr, sel('refYr', opt('same', T.sameYr, sec.refYr) + opt('all', T.allYr, sec.refYr) + allYears.map(y => opt(y, y, sec.refYr)).join('')))}
        ${field(T.basis, sel('basis', opt('mean', T.bMean(NOUN[LV(t)]), sec.basis) + (SUB[LV(t)] ? opt('loc', T.bLoc(SUB[LV(t)].name), sec.basis) : opt('station', T.bSt, sec.basis))))}
        ${scope}
        ${pct(T.pctRef, 'pct', 500)}
        ${pct(T.thr, 'thr', 100)}
      </div>`;
  } else if (sec.kind === 'yr') {
    ctl = `<div class="locrep-ctls">
        ${field(T.start, sel('start', years.slice(0, -1).map(y => opt(y, y, sec.start)).join('') || opt('', '—', '')))}
        ${field(T.nYr, sel('n', Array.from({ length: Math.max(0, years.length - Math.max(0, years.indexOf(sec.start))) - 1 }, (_, k) => k + 2).map(n => opt(n, n, sec.n)).join('') || opt('', '—', '')))}
        ${scope}
        ${pct(T.pctYr, 'pct', 500)}
        <span class="locrep-span">${spanYears(years, sec).join(' → ')}</span>
      </div>`;
  } else {
    ctl = `<div class="locrep-ctls">
        ${sec.between ? '' : field(T.col, sel('col', groupColumns(t).map(c => opt(c, c, sec.col)).join('')))}
        ${field(T.year, sel('yr', years.map(y => opt(y, y, sec.yr)).join('')))}
        ${scope}
        ${pct(T.pctRef, 'pct', 500)}
        ${pct(T.thr, 'thr', 100)}
        <span class="locrep-span">${sec._numeric == null ? '' : sec._numeric ? T.numHint : T.grpHint}</span>
      </div>`;
  }
  const tag = sec.kind === 'col' && sec._numeric != null ? `<span class="locrep-tag">${sec._numeric ? T.tagNum : T.tagGrp}</span>` : '';
  return `<section class="locrep-sec" data-s="${i}">
    <div class="locrep-sh"><span class="locrep-num">${i + 1}</span><b>${esc(secTitle(sec, T))}</b>${tag}
      <button type="button" class="locrep-secdel" aria-label="${T.delSec} ${esc(secTitle(sec, T))}">× ${T.delSec}</button></div>
    ${ctl}
    <div class="locrep-res">${resHtml(sec, r, T)}</div>
  </section>`;
}

function workspaceInner(t, L, isEN) {
  const sm = stationMeans(rowsOf(t));
  const cfg = cfgOf(t, L, sm), T = TX(isEN);
  const R = rep(t);
  const type = TYPE_CFG[B(t)]?.name || t;
  /* what this Location / Field / Project holds, for the crumb */
  const mine = rowsOf(t).filter(r => r.loc === L.loc);
  const vals = k => [...new Set(mine.map(r => r[k]).filter(v => !blank(v)).map(String))].sort(natural);
  const lv = LV(t), noun = NOUN[lv];
  const crumb = [T.title, type, lv === 'loc' && vals('proj').length ? 'Project: ' + vals('proj').join(', ') : '',
    lv === 'proj' && vals('area').length ? 'Field: ' + vals('area').join(', ') : '',
    lv !== 'loc' ? 'Location: ' + vals('loc0').join(', ') : ''].filter(Boolean).join(' · ');
  const cols = groupColumns(t);
  const opt = (v, label) => `<option value="${esc(v)}">${esc(label)}</option>`;
  return `<div class="locrep-top">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/></svg>
      <div class="locrep-heading"><span class="locrep-crumb">${esc(crumb)}</span><span class="locrep-big">${T.now(noun)} <b>${esc(L.loc)}</b></span></div>
      <label class="locrep-switch"><span>${T.switchLoc(noun)}</span><select class="locrep-in" data-k="active">${R.list.map(x => `<option value="${esc(x.loc)}"${x.loc === L.loc ? ' selected' : ''}>${esc(x.loc)}</option>`).join('')}</select></label>
      <button type="button" class="btn locrep-reset">${T.resetLoc(esc(L.loc))}</button>
      <button type="button" class="btn locrep-close">${T.closeWs}</button>
    </div>
    <div class="locrep-body">
      ${cfg.secs.length ? cfg.secs.map((s, i) => secHtml(t, L, s, i, isEN, sm)).join('') : `<p class="locrep-emptysec">${T.empty}</p>`}
      <div class="locrep-addsec"><span class="locrep-plus" aria-hidden="true">+</span><span>${T.addSec}</span>
        <select class="locrep-addsel" aria-label="${T.addSec}">${opt('', T.addPick)}${betweenSec(t, L, sm) ? opt('between', T.kBetween(lv === 'field' ? 'Location' : 'Field')) : ''}${opt('ref', T.kRef)}${opt('yr', T.kYr)}
          <optgroup label="${esc(T.byCols)}">${cols.length ? cols.map(c => opt('col:' + c, c)).join('') : `<option value="" disabled>${T.noCols}</option>`}</optgroup></select>
        <button type="button" class="btn locrep-addbtn">${T.addBtn}</button><span class="locrep-adderr" aria-live="polite"></span></div>
      <div class="locrep-acts"><button type="button" class="btn locrep-copy">${T.copy}</button>
        <label class="locrep-pdfopt"><input type="checkbox" class="locrep-in" data-k="pdf"${cfg.pdf ? ' checked' : ''}> ${T.inPdf}</label>
        <span class="locrep-done" aria-live="polite"></span></div>
    </div>`;
}

/** the button in a Location row of the card */
export function repButtonHtml(t, L, isEN) {
  const on = rep(t).active === L.loc, T = TX(isEN);
  return `<button type="button" class="btn locrep-open${on ? ' on' : ''}" data-loc="${esc(L.loc)}" aria-pressed="${on}">${on ? '✓ ' + T.on : T.open}</button>`;
}

/** what has been summarised for a Location: "สรุปแล้ว 2 หัวข้อ" + one chip per section
    (grey when the section has no text yet) — stays visible after the workspace is closed */
export function repStatusHtml(t, L, isEN) {
  const T = TX(isEN), cfg = rep(t).cfg.get(L.loc);
  const res = cfg && cfg.secs.length ? allResults(t, L, isEN) : [];
  const done = res.filter(r => r.text).length;
  const inner = !res.length ? `<span class="locrep-stnone">${T.notYet}</span>`
    : `<span class="locrep-stn${done ? ' ok' : ''}">${done ? '✓ ' : ''}${T.doneN(done)}</span>` +
      res.map(r => `<span class="locrep-chip${r.text ? ' ok' : ''}" title="${esc(secTitle(r.sec, T))}${r.text ? '' : ' · ' + T.noText}">${esc(T.short(r.sec))}</span>`).join('');
  return `<div class="locrep-status" data-loc="${esc(L.loc)}">${inner}</div>`;
}

/** how many Locations have at least one finished summary */
export function repDoneCount(t, list) {
  const R = rep(t);
  return list.filter(L => R.cfg.get(L.loc)?.secs.length && allResults(t, L, LANG === 'en').some(r => r.text)).length;
}

/** the workspace box (goes in a row under the active Location), or '' when none is being summarised */
export function workspaceHtml(t, list, isEN) {
  const R = rep(t);
  const L = list.find(x => x.loc === R.active);
  if (!L) return '';
  return `<div class="locrep" data-loc="${esc(L.loc)}">${workspaceInner(t, L, isEN)}</div>`;
}

/** the result row for the PDF: Locations that have a summary ticked "Include in PDF" */
export function repPrintHtml(t, L, isEN, ncol) {
  const R = rep(t);
  if (!R.cfg.get(L.loc)?.pdf) return '';
  const res = allResults(t, L, isEN).filter(r => r.text);
  if (!res.length) return '';
  const T = TX(isEN);
  return `<tr class="locrep-row"><td colspan="${ncol}"><div class="locrep-print"><b>${T.title} · ${esc(L.loc)}</b>${res.map((r, i) =>
    `<div class="locrep-psec"><i>${i + 1}. ${esc(secTitle(r.sec, T))}</i>${r.html}</div>`).join('')}</div></td></tr>`;
}

/** wire the card once (event delegation); `rerender` redraws the whole card */
export function wireRep(t, el, list, rerender, totalText = n => String(n)) {
  const R = rep(t);
  R.list = list;
  R.totalText = totalText;
  R.rerender = rerender; // the latest one: it closes over the current filtered rows
  if (el.dataset.repWired) return;
  el.dataset.repWired = '1';
  const findL = loc => R.list.find(L => String(L.loc) === loc);
  const redraw = box => {
    const L = findL(box.dataset.loc);
    if (!L) return;
    box.innerHTML = workspaceInner(t, L, LANG === 'en');
    /* the status in the Location row and the card header follow the workspace */
    const st = [...el.querySelectorAll('.locrep-status')].find(x => x.dataset.loc === String(L.loc));
    if (st) st.outerHTML = repStatusHtml(t, L, LANG === 'en');
    const n = el.querySelector('.locrep-total');
    if (n) n.textContent = R.totalText(repDoneCount(t, R.list));
    saveRep(t);
  };
  const secOf = (box, node) => {
    const cfg = R.cfg.get(box.dataset.loc);
    const s = node.closest('.locrep-sec');
    return cfg && s ? cfg.secs[Number(s.dataset.s)] : null;
  };
  const goTo = (loc, control) => {
    R.active = loc;
    if (loc != null) hiddenLocs(t).delete(loc);
    R.rerender(control);
  };

  el.addEventListener('click', e => {
    /* banner and clear-all (card level) */
    if (e.target.closest('.locrep-keep')) { R.banner = null; R.rerender(); return; }
    if (e.target.closest('.locrep-fresh') || e.target.closest('.locrep-clear-yes')) { clearAll(t); R.rerender(); return; }
    if (e.target.closest('.locrep-clearall')) { const c = el.querySelector('.locrep-confirm'); if (c) c.hidden = !c.hidden; return; }
    if (e.target.closest('.locrep-clear-no')) { const c = el.querySelector('.locrep-confirm'); if (c) c.hidden = true; return; }
    const ca = e.target.closest('.locrep-copyall');
    if (ca) {
      const isEN = LANG === 'en', { n, text } = allText(t, isEN);
      const was = ca.textContent;
      if (text && navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(() => { ca.textContent = TX(isEN).copiedN(n); setTimeout(() => { ca.textContent = was; }, 1600); }, () => {});
      return;
    }
    const open = e.target.closest('.locrep-open');
    if (open) { goTo(R.active === open.dataset.loc ? null : open.dataset.loc, open); return; }
    const box = e.target.closest('.locrep');
    if (!box) return;
    const cfg = R.cfg.get(box.dataset.loc);
    if (!cfg) return;
    if (e.target.closest('.locrep-close')) { goTo(null); return; }
    if (e.target.closest('.locrep-reset')) {
      if (!window.confirm(TX(LANG === 'en').resetAsk(box.dataset.loc))) return;
      R.cfg.delete(box.dataset.loc);
      redraw(box);
      return;
    }
    const hit = e.target.closest('.locrep-hit');
    if (hit) {
      /* a search hit fills the reference row its box sits in */
      const sec = secOf(box, hit), i = Number(hit.dataset.i);
      if (sec?.refSel[i]) sec.refSel[i] = { loc: hit.dataset.hloc, st: hit.dataset.hst };
      const si = hit.closest('.locrep-sec').dataset.s;
      redraw(box);
      box.querySelector(`.locrep-sec[data-s="${si}"] .locrep-q[data-i="${i}"]`)?.focus();
      return;
    }
    if (e.target.closest('.locrep-addbtn')) {
      const v = box.querySelector('.locrep-addsel').value;
      if (!v) { box.querySelector('.locrep-adderr').textContent = TX(LANG === 'en').addErr; return; }
      const L = findL(box.dataset.loc);
      const sm = stationMeans(rowsOf(t));
      const ns = v === 'between' ? betweenSec(t, L, sm) : v.startsWith('col:') ? newSec('col', L, sm, v.slice(4)) : newSec(v, L, sm);
      /* the new section starts with the parameters of the one before it (no re-ticking) */
      const prev = cfg.secs[cfg.secs.length - 1];
      if (prev?.scope) { ns.scope = prev.scope; if (prev.pks) ns.pks = [...prev.pks]; }
      cfg.secs.push(ns);
      redraw(box);
      box.querySelector(`.locrep-sec[data-s="${cfg.secs.length - 1}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      return;
    }
    if (e.target.closest('.locrep-secdel')) {
      cfg.secs.splice(Number(e.target.closest('.locrep-sec').dataset.s), 1);
      redraw(box);
      return;
    }
    if (e.target.closest('.locrep-copy')) {
      const L = findL(box.dataset.loc);
      const text = L ? allResults(t, L, LANG === 'en').map(r => r.text).filter(Boolean).join('\n\n') : '';
      const done = () => { const d = box.querySelector('.locrep-done'); if (d) { d.textContent = TX(LANG === 'en').copied; setTimeout(() => { d.textContent = ''; }, 1500); } };
      if (text && navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(done, () => {});
      return;
    }
    const sec = secOf(box, e.target);
    if (!sec) return;
    /* edit the text of a section, or go back to the generated one */
    const si = e.target.closest('.locrep-sec')?.dataset.s;
    if (e.target.closest('.locrep-eopen')) {
      sec._editing = true; redraw(box);
      const ta = box.querySelector(`.locrep-sec[data-s="${si}"] .locrep-ta`);
      if (ta) { ta.focus({ preventScroll: true }); ta.setSelectionRange(ta.value.length, ta.value.length); }
      return;
    }
    if (e.target.closest('.locrep-ecancel')) { sec._editing = false; redraw(box); return; }
    if (e.target.closest('.locrep-esave')) {
      const val = box.querySelector(`.locrep-sec[data-s="${si}"] .locrep-ta`)?.value ?? '';
      const auto = secResult(t, findL(box.dataset.loc), sec, LANG === 'en', stationMeans(rowsOf(t))).text;
      if (val.trim() === auto.trim()) { delete sec.edit; delete sec.editBase; } else { sec.edit = val.trim(); sec.editBase = auto; }
      sec._editing = false; redraw(box);
      return;
    }
    if (e.target.closest('.locrep-erevert')) { delete sec.edit; delete sec.editBase; redraw(box); return; }
    if (e.target.closest('.locrep-add')) {
      sec.refSel.push({ loc: '', st: '' });
      const si = e.target.closest('.locrep-sec').dataset.s;
      redraw(box);
      box.querySelector(`.locrep-sec[data-s="${si}"] .locrep-q[data-i="${sec.refSel.length - 1}"]`)?.focus(); // type straight into the new row
    } else if (e.target.closest('.locrep-del')) {
      sec.refSel.splice(Number(e.target.closest('.locrep-del').dataset.i), 1);
      if (!sec.refSel.length) sec.refSel.push({ loc: '', st: '' });
      redraw(box);
    }
  });

  /* close the search hits on an outside click or Escape */
  document.addEventListener('click', e => { if (!e.target.closest('.locrep-find')) el.querySelectorAll('.locrep-hits').forEach(h => { h.hidden = true; }); });
  el.addEventListener('keydown', e => { if (e.key === 'Escape' && e.target.closest('.locrep-find')) e.target.closest('.locrep-find').querySelector('.locrep-hits').hidden = true; });

  /* search box: type part of a station or Location name, click a hit to fill that row */
  el.addEventListener('input', e => {
    const q = e.target.closest('.locrep-q');
    const box = q && q.closest('.locrep');
    if (!box) return;
    const L = findL(box.dataset.loc), hits = q.closest('.locrep-find').querySelector('.locrep-hits');
    const s = q.value.trim().toLowerCase();
    if (!L || !s) { hits.hidden = true; hits.innerHTML = ''; return; }
    const T = TX(LANG === 'en');
    const found = [];
    stationsByLoc(stationMeans(rowsOf(t))).filter(g => g.loc !== L.loc).forEach(g => {
      if (String(g.loc).toLowerCase().includes(s)) found.push({ loc: g.loc, st: '', label: `${g.loc} · ${T.wholeLoc} (${g.stations.length})` });
      g.stations.forEach(st => { if (String(st).toLowerCase().includes(s)) found.push({ loc: g.loc, st, label: `${st} · ${g.loc}` }); });
    });
    hits.hidden = false;
    hits.innerHTML = found.length
      ? found.slice(0, 30).map(f => `<button type="button" class="locrep-hit" role="option" data-i="${q.dataset.i}" data-hloc="${esc(f.loc)}" data-hst="${esc(f.st)}">${esc(f.label)}</button>`).join('')
      : `<span class="locrep-nohit">${T.noMatch}</span>`;
  });

  el.addEventListener('change', e => {
    if (e.target.closest('.locrep-addsel')) { e.target.closest('.locrep').querySelector('.locrep-adderr').textContent = ''; return; }
    const inp = e.target.closest('.locrep-in');
    const box = e.target.closest('.locrep');
    if (!inp || !box) return;
    const cfg = R.cfg.get(box.dataset.loc);
    if (!cfg) return;
    const k = inp.dataset.k;
    if (k === 'active') { goTo(inp.value, inp); return; }
    if (k === 'pdf') { cfg.pdf = inp.checked; saveRep(t); return; }
    const sec = secOf(box, inp);
    if (!sec) return;
    if (k === 'refLoc' || k === 'refSt') {
      const sel = sec.refSel[Number(inp.dataset.i)];
      if (sel) { if (k === 'refLoc') { sel.loc = inp.value; sel.st = ''; } else sel.st = inp.value; }
    } else if (k === 'thr' || k === 'pct') {
      const v = parseFloat(inp.value);
      sec[k] = Number.isFinite(v) && v >= 0 ? v : (k === 'thr' ? 10 : sec.kind === 'yr' ? 10 : 20);
    } else if (k === 'yr' || k === 'start' || k === 'n') sec[k] = inp.value === '' ? null : Number(inp.value);
    else if (k === 'refYr') sec.refYr = inp.value === 'same' || inp.value === 'all' ? inp.value : Number(inp.value);
    else if (k === 'scope') {
      /* switching to "choose" starts from what the section covered so far */
      if (inp.value === 'pick' && !sec.pks) sec.pks = pksFor(findL(box.dataset.loc), sec, stationMeans(rowsOf(t)));
      sec.scope = inp.value;
      const si = inp.closest('.locrep-sec').dataset.s;
      redraw(box);
      if (sec.scope === 'pick') { const d = box.querySelector(`.locrep-sec[data-s="${si}"] .locrep-pk`); if (d) d.open = true; }
      return;
    } else sec[k] = inp.value;
    redraw(box);
  });

  /* the Parameter checklist: tick / untick, select all / over a standard / clear —
     the section redraws and the checklist stays open */
  const keepOpen = (box, si, q, top = 0, y = null) => {
    const d = box.querySelector(`.locrep-sec[data-s="${si}"] .locrep-pk`);
    if (!d) return;
    d.open = true;
    const qi = d.querySelector('.locrep-pkq');
    if (qi && q) { qi.value = q; filterPk(qi); qi.focus({ preventScroll: true }); }
    /* back to where the user was in the list (and on the page) */
    const lst = d.querySelector('.locrep-pklist');
    if (lst) lst.scrollTop = top;
    if (y != null) window.scrollTo(window.scrollX, y);
  };
  const listTop = node => node.closest('.locrep-pkpop')?.querySelector('.locrep-pklist')?.scrollTop || 0;
  const filterPk = qi => {
    const s = qi.value.trim().toLowerCase();
    qi.closest('.locrep-pkpop').querySelectorAll('.locrep-pklist label').forEach(l => { l.hidden = !!s && !l.textContent.toLowerCase().includes(s); });
  };
  el.addEventListener('change', e => {
    const cb = e.target.closest('.locrep-pkcb');
    const box = cb && cb.closest('.locrep');
    if (!box) return;
    const sec = secOf(box, cb);
    if (!sec) return;
    const set = new Set(sec.pks || []);
    cb.checked ? set.add(cb.value) : set.delete(cb.value);
    sec.pks = [...set];
    const si = cb.closest('.locrep-sec').dataset.s, q = cb.closest('.locrep-pkpop').querySelector('.locrep-pkq')?.value || '';
    const top = listTop(cb), y = window.scrollY;
    redraw(box);
    keepOpen(box, si, q, top, y);
  });
  el.addEventListener('click', e => {
    const b = e.target.closest('.locrep-pkacts [data-pk]');
    const box = b && b.closest('.locrep');
    if (!box) return;
    const sec = secOf(box, b), L = findL(box.dataset.loc);
    if (!sec || !L) return;
    const pop = b.closest('.locrep-pkpop'), q = pop.querySelector('.locrep-pkq')?.value || '';
    const shown = [...pop.querySelectorAll('.locrep-pklist label')].filter(l => !l.hidden).map(l => l.querySelector('input').value);
    const set = new Set(sec.pks || []);
    if (b.dataset.pk === 'all') shown.forEach(pk => set.add(pk));
    else if (b.dataset.pk === 'none') shown.forEach(pk => set.delete(pk));
    else { set.clear(); L.exceeding.forEach(x => set.add(x.pk)); }
    sec.pks = [...set];
    const si = b.closest('.locrep-sec').dataset.s;
    const top = listTop(b), y = window.scrollY;
    redraw(box);
    keepOpen(box, si, q, top, y);
  });
  el.addEventListener('input', e => { const qi = e.target.closest('.locrep-pkq'); if (qi) filterPk(qi); });
  /* +/− on a long station list: no redraw, just flip the list (and remember it for this section) */
  el.addEventListener('click', e => {
    const b = e.target.closest('.locrep-more');
    const box = b && b.closest('.locrep');
    if (!box) return;
    const sec = secOf(box, b);
    if (!sec) return;
    sec._open ??= new Set();
    const pk = b.dataset.pk, open = !sec._open.has(pk);
    open ? sec._open.add(pk) : sec._open.delete(pk);
    const list = b.closest('.locrep-offs');
    list.classList.toggle('open', open);
    b.setAttribute('aria-expanded', String(open));
    b.textContent = open ? TX(LANG === 'en').less : TX(LANG === 'en').more(list.querySelectorAll('.x-more').length);
  });
  document.addEventListener('click', e => { if (!e.target.closest('.locrep-pk')) el.querySelectorAll('.locrep-pk[open]').forEach(d => { d.open = false; }); });
}
