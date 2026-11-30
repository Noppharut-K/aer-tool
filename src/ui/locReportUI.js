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
 * Settings live in memory per tab × Location (reset when a new file loads).
 */

import { LANG } from '../utils/lang.js';
import { fmtVal } from '../core/analysis.js';
import {
  stationMeans, locYears, stationsByLoc, compareRef, compareYears, refParagraph, yearParagraph,
  exceedParagraph, exceedYearsParagraph, compareByColumn, columnParagraph,
} from '../core/locReport.js';
import { getLocationOverview } from '../core/report.js';
import { projectRows, projectBdl } from './overviewFilter.js';
import { getState, getStandardsFor, getColMap, getParamCols } from '../core/state.js';
import { TYPE_CFG } from '../core/standards.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const natural = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
const REF_NAME = /base|ref|control|อ้างอิง|ควบคุม/i;
const NOT_A_GROUP = /date|วันที่|time|เวลา|remark|หมายเหตุ|note|sample.?id|lab/i;

/* per tab: { active: loc | null, cfg: Map(loc → { secs: [...], pdf }), list, raw, rerender } */
const REP = {};
const rep = t => {
  const R = (REP[t] ??= { active: null, cfg: new Map(), list: [], raw: null });
  /* a new file: start over (stations and years may differ). A re-run of the
     same file (e.g. a new MRL choice) keeps the workspace and its picks. */
  if (R.raw !== getState(t).raw) { R.raw = getState(t).raw; R.active = null; R.cfg.clear(); }
  return R;
};
export const activeLoc = t => rep(t).active;

/** columns of the file that can group stations: not a parameter, not Location / Station / Year / Project / coordinates */
export function groupColumns(t) {
  const st = getState(t), map = getColMap(t);
  if (!map) return [];
  const used = new Set([...getParamCols(t), ...['loc', 'st', 'year', 'project', 'utmN', 'utmE', 'paramName', 'value', 'unit', 'mrl'].map(k => map.fields?.[k]).filter(Boolean)]);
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
  return { kind: 'col', col, yr, scope, pct: 20 };
}
function cfgOf(t, L, sm) {
  const R = rep(t);
  if (!R.cfg.has(L.loc)) R.cfg.set(L.loc, { secs: [newSec('ref', L, sm)], pdf: true });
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
function exceedItems(t, L, yr, pks) {
  const rows = projectRows(t).filter(r => r.loc === L.loc && r.yr === yr);
  const bdl = projectBdl(t).filter(r => r.loc === L.loc && r.yr === yr);
  const ov = getLocationOverview(t, rows, bdl)[0];
  return pks.filter(pk => getStandardsFor(t, pk).length).map(pk => {
    const e = ov?.exceeding.find(x => x.pk === pk);
    const measured = new Set([...rows, ...bdl].filter(r => r.pk === pk && r.st != null).map(r => r.st));
    const exSt = new Set(e ? e.stations.map(s => s.st) : []);
    return {
      pk, unit: e?.unit || rows.find(r => r.pk === pk)?.unit || '', m: measured.size,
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
  now: isEN ? 'Summarising · Location:' : 'กำลังสรุป · Location:',
  switchLoc: isEN ? 'Switch Location' : 'เปลี่ยน Location',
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
  bMean: isEN ? 'Location mean' : 'ค่าเฉลี่ยของ Location',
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
  thOff: p => isEN ? `Stations off by > ${p}%` : `Station ที่ต่างเกิน ${p}%`,
  thChg: isEN ? 'Change' : 'เปลี่ยนแปลง',
  thPat: isEN ? 'Pattern' : 'รูปแบบ',
  pat: { dec: isEN ? 'falls along it' : 'ลดลงตามคอลัมน์', inc: isEN ? 'rises along it' : 'เพิ่มขึ้นตามคอลัมน์', flat: isEN ? 'similar' : 'ใกล้เคียงกัน', none: isEN ? 'no clear pattern' : 'ไม่มีรูปแบบชัดเจน', spread: isEN ? 'differs by group' : 'ต่างกันตามกลุ่ม' },
  mean: isEN ? ' (mean)' : ' (เฉลี่ย)',
  none: isEN ? 'none' : 'ไม่มี',
  nHi: n => isEN ? `higher ${n}` : `สูงกว่า ${n}`,
  nLo: n => isEN ? `lower ${n}` : `ต่ำกว่า ${n}`,
  ofN: (n, m) => isEN ? `(${n} of ${m} stations)` : `(${n} จาก ${m} Station)`,
  more: n => isEN ? `+ ${n} more` : `+ อีก ${n} Station`,
  less: isEN ? '− Show fewer' : '− ย่อ',
  notYet: isEN ? 'Not summarised' : 'ยังไม่สรุป',
  doneN: n => isEN ? `${n} summar${n > 1 ? 'ies' : 'y'}` : `สรุปแล้ว ${n} หัวข้อ`,
  noText: isEN ? 'incomplete' : 'ยังไม่ครบ',
  short: s => s.kind === 'ref' ? 'Baseline / REF' : s.kind === 'yr' ? (isEN ? 'Years' : 'รายปี') : s.col,
});
const secTitle = (s, T) => s.kind === 'ref' ? T.kRef : s.kind === 'yr' ? T.kYr : T.kCol(s.col);

const relCls = r => !r ? '' : r.kind === 'hi' ? 'up' : r.kind === 'lo' ? 'dn' : 'eq';
function relTxt(r, isEN) {
  if (!r) return '—';
  if (r.kind === 'eq') return (isEN ? 'similar ' : 'ใกล้เคียง ') + `(${r.p >= 0 ? '+' : ''}${Math.round(r.p)}%)`;
  const by = r.kind === 'hi' && r.ratio >= 2 && r.ratio !== Infinity ? (isEN ? `${r.ratio.toFixed(1)}×` : `${r.ratio.toFixed(1)} เท่า`) : `${Math.round(Math.abs(r.p))}%`;
  return (r.kind === 'hi' ? (isEN ? 'higher ' : 'สูงกว่า ') : (isEN ? 'lower ' : 'ต่ำกว่า ')) + by;
}
const paras = text => text.split('\n\n').map(p => `<div class="locrep-para">${esc(p)}</div>`).join('');

/** one section's result: table + paragraph(s) */
function secResult(t, L, sec, isEN, sm) {
  const T = TX(isEN);
  const pks = pksFor(L, sec, sm);
  if (!pks.length) return { html: `<p class="locrep-err">${T.pkZero}</p>`, text: '' };
  if (sec.kind === 'ref') {
    const { groups, refs } = refGroups(sec, sm);
    if (!refs.length) return { html: `<p class="locrep-err">${T.pickRef}</p>`, text: '' };
    const c = { ...sec, refs, refGroups: groups, pks };
    const res = compareRef(sm, L.loc, c);
    const ex = exceedParagraph(sec.yr, exceedItems(t, L, sec.yr, pks), sec.thr, isEN);
    const text = [refParagraph(t, L.loc, c, res, isEN), ex].filter(Boolean).join('\n\n');
    const table = sec.basis === 'station'
      ? `<table class="locrep-out"><tr><th>Parameter</th><th>${T.thRef}${T.mean}</th><th>${T.thOff(sec.pct)}</th></tr>${res.rows.map(r => {
          const off = r.stations.filter(s => s.rel && s.rel.kind !== 'eq');
          /* long lists fold to the first few, with a +/− button (kept open per parameter across redraws) */
          const open = sec._open?.has(r.pk), FEW = 6, nHi = off.filter(s => s.rel.kind === 'hi').length, nLo = off.length - nHi;
          const counts = `<span class="locrep-cnt">${[nHi ? `<span class="up">${T.nHi(nHi)}</span>` : '', nLo ? `<span class="dn">${T.nLo(nLo)}</span>` : ''].filter(Boolean).join(' · ')} ${T.ofN(off.length, r.stations.length)}</span>`;
          const more = off.length > FEW ? `<button type="button" class="locrep-more" data-pk="${esc(r.pk)}" aria-expanded="${!!open}">${open ? T.less : T.more(off.length - FEW)}</button>` : '';
          return `<tr><td>${esc(r.pk)}</td><td>${r.b == null ? '—' : fmtVal(r.b) + (r.unit ? ' ' + esc(r.unit) : '')}</td><td>${off.length
            ? `${counts}<div class="locrep-offs${open ? ' open' : ''}">${off.map((s, j) => `<span class="${relCls(s.rel)}${j >= FEW ? ' x-more' : ''}">${esc(s.st)} ${fmtVal(s.val)} · ${esc(relTxt(s.rel, isEN))}</span>`).join('')}${more}</div>`
            : `<span class="eq">${T.none} (${r.stations.length} Station)</span>`}</td></tr>`; }).join('')}</table>`
      : `<table class="locrep-out"><tr><th>Parameter</th><th>${esc(T.thLoc(L.loc, sec.yr))}${T.mean}</th><th>${T.thRef}${T.mean}</th><th>${T.thRes}</th></tr>${res.rows.map(r =>
          `<tr><td>${esc(r.pk)}</td><td>${fmtVal(r.a)}${r.unit && r.a != null ? ' ' + esc(r.unit) : ''}</td><td>${fmtVal(r.b)}${r.unit && r.b != null ? ' ' + esc(r.unit) : ''}</td><td class="${relCls(r.rel)}">${esc(relTxt(r.rel, isEN))}</td></tr>`).join('')}</table>`;
    return { html: table + paras(text), text };
  }
  if (sec.kind === 'yr') {
    const years = spanYears(locYears(sm, L.loc), sec);
    if (years.length < 2) return { html: `<p class="locrep-err">${T.fewYr}</p>`, text: '' };
    const c = { years, pks, pct: sec.pct };
    const res = compareYears(sm, L.loc, c);
    const exItems = pks.filter(pk => getStandardsFor(t, pk).length).map(pk => ({
      pk, per: years.map(yr => { const it = exceedItems(t, L, yr, [pk])[0]; return { yr, n: it ? it.ex.length : 0, m: it ? it.m : 0 }; }),
    }));
    const text = [yearParagraph(t, L.loc, c, res, isEN), exceedYearsParagraph(years, exItems, isEN)].filter(Boolean).join('\n\n');
    const table = `<table class="locrep-out"><tr><th>Parameter</th>${years.map(y => `<th>${y}</th>`).join('')}<th>${T.thChg} (${years[0]}→${years[years.length - 1]})</th></tr>${res.map(r =>
      `<tr><td>${esc(r.pk)}${r.unit ? ` <span class="locsum-sub" style="display:inline">${esc(r.unit)}</span>` : ''}</td>${years.map(y => `<td>${fmtVal(r.by[y])}</td>`).join('')}<td class="${relCls(r.rel)}">${r.rel ? (r.rel.kind === 'eq' ? (isEN ? 'similar ' : 'ใกล้เคียง ') : r.rel.kind === 'hi' ? (isEN ? 'up ' : 'เพิ่มขึ้น ') : (isEN ? 'down ' : 'ลดลง ')) + `${r.rel.p >= 0 ? '+' : ''}${Math.round(r.rel.p)}%` : '—'}</td></tr>`).join('')}</table>`;
    return { html: table + paras(text), text };
  }
  /* by column: the station's value of that column in the chosen year */
  const stGroup = new Map();
  projectRows(t).forEach(r => {
    if (r.loc !== L.loc || r.yr !== sec.yr || r.st == null || stGroup.has(r.st)) return;
    const v = r.src?.[sec.col];
    if (v != null && String(v).trim() !== '') stGroup.set(r.st, v);
  });
  if (!stGroup.size) return { html: `<p class="locrep-err">${T.noCol}</p>`, text: '' };
  const res = compareByColumn(sm, L.loc, stGroup, { col: sec.col, yr: sec.yr, pks, pct: sec.pct });
  sec._numeric = res.numeric;
  const text = columnParagraph(t, L.loc, { col: sec.col, yr: sec.yr }, res, isEN);
  const patCls = p => p === 'dec' ? 'dn' : p === 'inc' ? 'up' : 'eq';
  const table = `<table class="locrep-out"><tr><th>Parameter</th>${res.groups.map(g => `<th>${esc(g.label)} <span class="locrep-n">(${g.stations.size})</span></th>`).join('')}<th>${T.thPat}</th></tr>${res.rows.map(r =>
    `<tr><td>${esc(r.pk)}${r.unit ? ` <span class="locsum-sub" style="display:inline">${esc(r.unit)}</span>` : ''}</td>${r.by.map(v => `<td>${fmtVal(v)}</td>`).join('')}<td class="${patCls(r.pattern)}">${r.pattern ? T.pat[r.pattern] : '—'}</td></tr>`).join('')}</table>`;
  return { html: table + paras(text), text };
}

/** every section of a Location, in order — for copy and PDF */
function allResults(t, L, isEN) {
  const sm = stationMeans(projectRows(t));
  const cfg = cfgOf(t, L, sm);
  return cfg.secs.map(sec => ({ sec, ...secResult(t, L, sec, isEN, sm) }));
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
  const r = secResult(t, L, sec, isEN, sm);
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
        ${field(T.basis, sel('basis', opt('mean', T.bMean, sec.basis) + opt('station', T.bSt, sec.basis)))}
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
        ${field(T.col, sel('col', groupColumns(t).map(c => opt(c, c, sec.col)).join('')))}
        ${field(T.year, sel('yr', years.map(y => opt(y, y, sec.yr)).join('')))}
        ${scope}
        ${pct(T.pctRef, 'pct', 500)}
        <span class="locrep-span">${sec._numeric == null ? '' : sec._numeric ? T.numHint : T.grpHint}</span>
      </div>`;
  }
  const tag = sec.kind === 'col' && sec._numeric != null ? `<span class="locrep-tag">${sec._numeric ? T.tagNum : T.tagGrp}</span>` : '';
  return `<section class="locrep-sec" data-s="${i}">
    <div class="locrep-sh"><span class="locrep-num">${i + 1}</span><b>${esc(secTitle(sec, T))}</b>${tag}
      <button type="button" class="locrep-secdel" aria-label="${T.delSec} ${esc(secTitle(sec, T))}">× ${T.delSec}</button></div>
    ${ctl}
    <div class="locrep-res">${r.html}</div>
  </section>`;
}

function workspaceInner(t, L, isEN) {
  const sm = stationMeans(projectRows(t));
  const cfg = cfgOf(t, L, sm), T = TX(isEN);
  const R = rep(t);
  const type = TYPE_CFG[t]?.name || t;
  const projs = [...new Set(projectRows(t).filter(r => r.loc === L.loc).map(r => r.proj).filter(p => p && p !== '—'))];
  const crumb = [T.title, type, projs.length ? 'Project: ' + projs.join(', ') : ''].filter(Boolean).join(' · ');
  const cols = groupColumns(t);
  const opt = (v, label) => `<option value="${esc(v)}">${esc(label)}</option>`;
  return `<div class="locrep-top">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/></svg>
      <div class="locrep-heading"><span class="locrep-crumb">${esc(crumb)}</span><span class="locrep-big">${T.now} <b>${esc(L.loc)}</b></span></div>
      <label class="locrep-switch"><span>${T.switchLoc}</span><select class="locrep-in" data-k="active">${R.list.map(x => `<option value="${esc(x.loc)}"${x.loc === L.loc ? ' selected' : ''}>${esc(x.loc)}</option>`).join('')}</select></label>
      <button type="button" class="btn locrep-close">${T.closeWs}</button>
    </div>
    <div class="locrep-body">
      ${cfg.secs.length ? cfg.secs.map((s, i) => secHtml(t, L, s, i, isEN, sm)).join('') : `<p class="locrep-emptysec">${T.empty}</p>`}
      <div class="locrep-addsec"><span class="locrep-plus" aria-hidden="true">+</span><span>${T.addSec}</span>
        <select class="locrep-addsel" aria-label="${T.addSec}">${opt('', T.addPick)}${opt('ref', T.kRef)}${opt('yr', T.kYr)}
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
  };
  const secOf = (box, node) => {
    const cfg = R.cfg.get(box.dataset.loc);
    const s = node.closest('.locrep-sec');
    return cfg && s ? cfg.secs[Number(s.dataset.s)] : null;
  };
  const goTo = loc => {
    R.active = loc;
    R.rerender();
    if (loc) requestAnimationFrame(() => el.querySelector('tr.locrep-cur')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  el.addEventListener('click', e => {
    const open = e.target.closest('.locrep-open');
    if (open) { goTo(R.active === open.dataset.loc ? null : open.dataset.loc); return; }
    const box = e.target.closest('.locrep');
    if (!box) return;
    const cfg = R.cfg.get(box.dataset.loc);
    if (!cfg) return;
    if (e.target.closest('.locrep-close')) { goTo(null); return; }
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
      const sm = stationMeans(projectRows(t));
      cfg.secs.push(v.startsWith('col:') ? newSec('col', L, sm, v.slice(4)) : newSec(v, L, sm));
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
    stationsByLoc(stationMeans(projectRows(t))).filter(g => g.loc !== L.loc).forEach(g => {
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
    if (k === 'active') { goTo(inp.value); return; }
    if (k === 'pdf') { cfg.pdf = inp.checked; return; }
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
      if (inp.value === 'pick' && !sec.pks) sec.pks = pksFor(findL(box.dataset.loc), sec, stationMeans(projectRows(t)));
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
