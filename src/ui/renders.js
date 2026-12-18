/**
 * renders.js — Data Overview dashboard: KPI strip, pivot-style grouped
 * table (column picker), search + pagination, empty states.
 */

import { LANG } from '../utils/lang.js';
import { getState, getParamCols, getStandardsFor } from '../core/state.js';
import { calcStat, computeOutlierStats, fmtVal, worstTierAmong } from '../core/analysis.js';
import { wireSearch, wirePagination } from './tableControls.js';
import { renderLocSummary, LOCSUM_TYPES } from './locSummaryUI.js';
import { renderOverviewFilter, filteredRows } from './overviewFilter.js';

/** types whose Data Overview has no stats table (its summary cards take its place) */
export const NO_TABLE = LOCSUM_TYPES;

function escHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

const PAGE_SIZE = 20;
const FIELD_LABEL = { year: { th: 'ปี', en: 'Year' }, loc: { th: 'Location', en: 'Location' }, st: { th: 'Station', en: 'Station' }, wl: { th: 'ระดับความลึก', en: 'Depth level' } };
const FIELD_ROWKEY = { year: 'yr', loc: 'loc', st: 'st', wl: 'wl' };
const DIM_ORDER = ['year', 'loc', 'st', 'wl'];

function checkedFields(t) {
  return [...document.querySelectorAll(`.fp-check[data-t="${t}"]:checked`)].map(c => c.value)
    .sort((a, b) => DIM_ORDER.indexOf(a) - DIM_ORDER.indexOf(b));
}

import { renderBrief } from './workspace.js';
export function renderDashboard(t) {
  const isEN = LANG === 'en';
  const state = getState(t);
  const body = document.getElementById(`${t}-dash-body`);
  const tableCard = document.getElementById(`${t}-table-card`);
  if (!body || !tableCard) return;

  updateFieldSummary(t);
  const noTable = NO_TABLE.includes(t);
  const outliers = document.getElementById(t+'-outlier-details');

  if (!state.analyzed || !state.rows.length) {
    outliers?.replaceChildren();
    const pendingMap = state.raw.length && !state.colMap;
    tableCard.style.display = ''; // the "no data yet" message lives here
    body.classList.add('is-empty');
    tableCard.innerHTML = `<div class="empty-state">
      <div class="empty-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/></svg></div>
      <h2>${pendingMap ? (isEN ? 'Map columns' : 'รอจับคู่คอลัมน์') : state.raw.length ? (isEN ? 'Ready to analyze' : 'พร้อมสำหรับการวิเคราะห์ข้อมูล') : (isEN ? 'No data imported yet' : 'ยังไม่มีการนำเข้าข้อมูล')}</h2>
      <p>${pendingMap ? (isEN ? 'Select Map columns in the toolbar to continue.' : 'เลือก “จับคู่คอลัมน์” ที่แถบเครื่องมือเพื่อทำต่อ') : state.raw.length
        ? (isEN ? 'Column mapping is confirmed — click Run analysis to build the dashboard.' : 'การจับคู่คอลัมน์ได้รับการยืนยันแล้ว กรุณากด "วิเคราะห์ข้อมูล" เพื่อประมวลผลและแสดงแดชบอร์ด')
        : (isEN ? 'Upload a wide-format Excel file or load the demo dataset to start.' : 'กรุณาอัปโหลดไฟล์ Excel หรือกด "ทดลอง Demo" เพื่อเริ่มต้นใช้งาน')}</p>
    </div>`;
    document.getElementById(`${t}-kpi-strip`).innerHTML = '';
    renderOverviewFilter(t, () => renderDashboard(t));
    renderBrief(t);
    ['proj', 'field', 'loc'].forEach(lv => renderLocSummary(t, undefined, lv));
    return;
  }
  body.classList.remove('is-empty');
  /* Year / Location filter (Sediment): everything below reads the picked rows */
  renderOverviewFilter(t, () => renderDashboard(t));
  renderBrief(t);
  const rows = filteredRows(t);
  /* Project → Field → Location: wide to narrow */
  ['proj', 'field', 'loc'].forEach(lv => renderLocSummary(t, rows, lv));

  const dims = checkedFields(t);
  const zThreshold = parseFloat(document.getElementById(`${t}-outlier`)?.value) || 0;
  const groups = buildGroups(rows, dims);

  if (outliers) renderOutlierDetails(outliers, groups, zThreshold, isEN);

  if (noTable) {
    tableCard.style.display = 'none';
    tableCard.innerHTML = '';
    /* no table to match: Exceeding / Passing count parameters (as their labels say),
       outliers are still found within each year + Location */
    renderKPIs(t, buildGroups(rows, []), zThreshold, rows, groups);
    return;
  }
  const searchEl = document.getElementById(`${t}-search`);
  wireSearch(searchEl, groups,
    (g, q) => g.pk.toLowerCase().includes(q) || dims.some(d => String(g.dims[d] ?? '').toLowerCase().includes(q)),
    filtered => {
      renderTable(t, tableCard, filtered, dims, zThreshold);
      renderKPIs(t, filtered, zThreshold, rows);
    }
  );
}

function updateFieldSummary(t) {
  const isEN = LANG === 'en';
  const dims = checkedFields(t);
  const el = document.getElementById(`${t}-fp-summary`);
  if (el) el.textContent = dims.length ? dims.map(d => isEN ? FIELD_LABEL[d].en : FIELD_LABEL[d].th).join(' + ') : (isEN ? 'Overview' : 'ภาพรวม');
}

/** KPI strip: Stations/Parameters stay whole-dataset inventory counts;
    Exceeding/Outliers/Passing are tallied from `groups` — the exact same
    grouped+search-filtered rows the table below renders — using the same
    per-group logic rowHtml() applies per row, so the numbers here are
    always exactly the sum of what's visible in the table (e.g. grouping
    by Station turns "Exceeding" into a count of exceeding Parameter+
    Station combinations, matching the breakdown the user is looking at). */
function renderKPIs(t, groups, zThreshold, rows = getState(t).rows, outlierGroups = groups) {
  const isEN = LANG === 'en';

  const stations = new Set(rows.map(r => r.st)).size;
  const parameters = new Set(rows.map(r => r.pk)).size;
  let exceeding = 0, passing = 0, notSet = 0, outlierCount = 0;
  groups.forEach(g => {
    const hasStd = g.statuses.some(s => s !== 'no_std');
    const hasExceed = g.statuses.some(s => s === 'exceed');
    if (!hasStd) notSet++;
    else if (hasExceed) exceeding++;
    else passing++;
  });
  if (zThreshold > 0) outlierGroups.forEach(g => {
    const { isOutlier } = computeOutlierStats(g.vals, zThreshold);
    outlierCount += g.vals.filter(isOutlier).length;
  });

  const cards = [
    { label: isEN ? 'Stations' : 'สถานี', val: stations, sub: isEN ? 'total sampled' : 'จุดเก็บตัวอย่างทั้งหมด', cls: '' },
    { label: isEN ? 'Parameters' : 'Parameters', val: parameters, sub: isEN ? 'tracked' : 'ที่ติดตามในชุดข้อมูลนี้', cls: '' },
    { label: isEN ? 'Exceeding' : 'เกินมาตรฐาน', val: exceeding, sub: isEN ? 'parameters over standard' : 'จำนวนพารามิเตอร์ที่เกินมาตรฐาน', cls: 'kpi-exceed' },
    { label: isEN ? `Outliers (${zThreshold || '—'}σ)` : `ค่าผิดปกติ (${zThreshold || '—'}σ)`, val: outlierCount, sub: isEN ? 'flagged values' : 'ค่าที่ระบุว่าผิดปกติทางสถิติ', cls: 'kpi-outlier' },
    { label: isEN ? 'Passing' : 'ผ่านมาตรฐาน', val: passing, sub: isEN ? 'within all standards' : 'อยู่ในเกณฑ์มาตรฐานทั้งหมด', cls: 'kpi-ok' },
  ];
  document.getElementById(`${t}-kpi-strip`).innerHTML = cards.map(c => `
    <div class="kpi-card ${c.cls}">
      <div class="kpi-top"><span class="kpi-label">${c.label}</span></div>
      <div class="kpi-val">${c.val}</div>
      <div class="kpi-sub">${c.sub}</div>
    </div>`).join('');
}

function buildGroups(rows, dims) {
  const map = {};
  rows.forEach(r => {
    const keyParts = [r.pk, ...dims.map(d => String(r[FIELD_ROWKEY[d]] ?? '—'))];
    const key = keyParts.join('||');
    if (!map[key]) {
      map[key] = { pk: r.pk, unit: r.unit, dims: {}, vals: [], readings: [], statuses: [], tiers: [], bdlCount: 0 };
      dims.forEach(d => { map[key].dims[d] = r[FIELD_ROWKEY[d]] ?? '—'; });
    }
    map[key].vals.push(r.val);
    map[key].readings.push(r);
    map[key].statuses.push(r.sc_status);
    if (r.sc_status === 'exceed') map[key].tiers.push(r.sc_tier ?? null);
    if (r.is_bdl) map[key].bdlCount++;
  });
  return Object.values(map);
}

function renderOutlierDetails(host, groups, threshold, isEN) {
  const tr = (th, en) => isEN ? en : th;
  const previous = host.querySelector('select')?.value;
  host.replaceChildren();
  const add = (parent, tag, text) => {
    const el = document.createElement(tag);
    if (text != null) el.textContent = text;
    parent.append(el);
    return el;
  };
  if (!(threshold > 0)) {
    add(host, 'p', tr('ปิดการตรวจค่าผิดปกติ', 'Outlier detection is off.'));
    return;
  }
  const flagged = new Map();
  for (const group of groups) {
    const { mean, sd, isOutlier } = computeOutlierStats(group.vals, threshold);
    for (const reading of group.readings) {
      if (!isOutlier(reading.val)) continue;
      if (!flagged.has(group.pk)) flagged.set(group.pk, []);
      flagged.get(group.pk).push({
        reading, mean, sd, z: (reading.val - mean) / sd, n: group.vals.length,
        scope: Object.entries(group.dims).map(([key, value]) => FIELD_LABEL[key][isEN ? 'en' : 'th'] + ' ' + value).join(' · '),
      });
    }
  }
  add(host, 'p', tr(
    'ระบบขึ้นธงเมื่อ |Z-score| มากกว่า '+threshold+' โดยเทียบกับค่าเฉลี่ยของกลุ่มเดียวกัน สาเหตุในภาคสนามหรือห้องแล็บต้องตรวจสอบเพิ่มเติม',
    'Readings are flagged when |Z-score| exceeds '+threshold+' relative to their group mean. Investigate the field or lab records to determine the cause.'
  ));
  if (!flagged.size) {
    add(host, 'p', tr('ไม่พบค่าผิดปกติตามเกณฑ์นี้', 'No readings exceed this outlier threshold.'));
    return;
  }
  const label = add(host, 'label', tr('เลือกพารามิเตอร์ ', 'Select parameter '));
  const select = add(label, 'select');
  for (const [key, items] of flagged) select.add(new Option(key+' ('+items.length+')', key));
  if (flagged.has(previous)) select.value = previous;
  const scroll = add(host, 'div');
  scroll.className = 'table-scroll';
  const draw = () => {
    scroll.replaceChildren();
    const table = add(scroll, 'table');
    table.className = 'report-table';
    const heading = add(table.createTHead(), 'tr');
    for (const title of [tr('สถานี / พื้นที่ / ปี','Station / location / year'),tr('ค่าที่ใช้วิเคราะห์','Analyzed value'),tr('กลุ่มอ้างอิง','Reference group'),tr('เหตุผลที่ถูกธง','Reason flagged'),tr('ผลเทียบมาตรฐาน','Standard status')]) add(heading, 'th', title);
    const body = table.createTBody();
    for (const { reading:r, mean, sd, z, n, scope } of flagged.get(select.value)) {
      const row = body.insertRow();
      const unit = r.unit ? ' '+r.unit : '';
      const analyzed = (r.is_bdl ? r.bdl_raw+' → ' : '')+String(r.val)+unit;
      const context = [r.st,r.loc,r.area,r.yr,r.wl].filter(value => value != null && value !== '' && value !== '—' && !Number.isNaN(value));
      const reference = (scope || tr('ข้อมูลที่เลือก','Selected data'))+' · n='+n+' · '+tr('เฉลี่ย ','Mean ')+fmtVal(mean)+unit+' · SD '+fmtVal(sd);
      const reason = (z > 0 ? tr('สูงกว่า','Above') : tr('ต่ำกว่า','Below'))+' '+tr('ค่าเฉลี่ย ','mean by ')+fmtVal(Math.abs(r.val-mean))+unit+' · Z '+fmtVal(z,3);
      const status = r.sc_status === 'exceed' ? tr('นอกเกณฑ์','Outside limits') : r.sc_status === 'pass' ? tr('ในเกณฑ์','Within limits') : tr('ไม่ได้ประเมิน','Unassessed');
      for (const text of [context.join(' · '),analyzed,reference,reason,[status,r.sc_tier].filter(Boolean).join(' · ')]) add(row,'td',text);
    }
  };
  select.addEventListener('change', draw);
  draw();
}

function renderTable(t, tableCard, groups, dims, zThreshold) {
  const isEN = LANG === 'en';
  if (!groups.length) {
    tableCard.innerHTML = `<div class="empty-state"><p>${isEN ? 'No rows match your filters.' : 'ไม่พบข้อมูลที่ตรงตามเงื่อนไขที่กำหนด'}</p></div>`;
    return;
  }
  groups.sort((a, b) => a.pk.localeCompare(b.pk) || dims.some(d => a.dims[d] !== b.dims[d]));

  const dimHeaders = dims.map(d => isEN ? FIELD_LABEL[d].en : FIELD_LABEL[d].th);
  const ths = ['Parameter', ...dimHeaders, isEN ? 'Unit' : 'หน่วย', 'n', 'Min', 'Max', 'Mean', 'SD', isEN ? 'Status' : 'สถานะ'];
  const NUM_COLS = 5; // n, Min, Max, Mean, SD — right-aligned to match their cells
  const firstNum = ths.length - 1 - NUM_COLS;

  tableCard.innerHTML = `
    <div class="table-scroll">
      <table>
        <thead><tr>${ths.map((h, i) => `<th${i >= firstNum && i < ths.length - 1 ? ' class="num"' : ''}>${h}</th>`).join('')}</tr></thead>
        <tbody id="${t}-tbody"></tbody>
      </table>
    </div>
    <div class="table-foot"><div id="${t}-page"></div></div>`;

  const tbody = document.getElementById(`${t}-tbody`);
  wirePagination(document.getElementById(`${t}-page`), groups, PAGE_SIZE, pageGroups => {
    tbody.innerHTML = pageGroups.map(g => rowHtml(t, g, dims, zThreshold, isEN)).join('');
  });
}

function rowHtml(t, g, dims, zThreshold, isEN) {
  const st = calcStat(g.vals);
  const hasStd = g.statuses.some(s => s !== 'no_std');
  const exceedN = g.statuses.filter(s => s === 'exceed').length;

  let status;
  if (!hasStd) {
    status = `<span class="chip chip-unset">${isEN ? 'Not yet set' : 'ยังไม่ตั้งมาตรฐาน'}</span>`;
  } else if (exceedN > 0) {
    // Color-code by severity: amber for a lesser tier, red only when the
    // most severe tier this parameter defines was actually breached —
    // an untiered parameter (blank tier) always reads as plain red.
    const entries = getStandardsFor(t, g.pk);
    const worstTier = worstTierAmong(entries, new Set(g.tiers));
    const mostSevere = entries.length ? (entries[entries.length - 1].tier || null) : null;
    const isMostSevere = !mostSevere || worstTier === mostSevere;
    const chipCls = isMostSevere ? 'chip-exceed' : 'chip-outlier';
    const tierSuffix = worstTier ? ` (${escHtml(worstTier)})` : '';
    status = `<span class="chip ${chipCls}">${isEN ? `${exceedN} exceeding` : `เกิน ${exceedN} ค่า`}${tierSuffix}</span>`;
  } else {
    status = `<span class="chip chip-ok">${isEN ? 'Within limits' : 'อยู่ในเกณฑ์'}</span>`;
  }

  let outlierTag = '';
  if (zThreshold > 0) {
    const { isOutlier } = computeOutlierStats(g.vals, zThreshold);
    const n = g.vals.filter(isOutlier).length;
    if (n > 0) outlierTag = `<span class="row-outlier-tag"><span class="chip chip-outlier">${n} ${isEN ? 'outlier' : 'ผิดปกติ'}${n > 1 ? 's' : ''}</span></span>`;
  }
  const bdlTag = g.bdlCount > 0 ? `<span class="row-outlier-tag"><span class="chip chip-outlier">${g.bdlCount} &lt; MRL</span></span>` : '';

  const dimCells = dims.map(d => `<td>${g.dims[d]}</td>`).join('');
  return `<tr class="${exceedN > 0 ? 'row-exceed' : ''}">
    <td class="param-cell">${g.pk}${outlierTag}${bdlTag}</td>
    ${dimCells}
    <td>${g.unit || '—'}</td>
    <td class="num">${st.n}</td>
    <td class="num">${fmtVal(st.min)}</td>
    <td class="num">${fmtVal(st.max)}</td>
    <td class="num">${fmtVal(st.mean)}</td>
    <td class="num">${fmtVal(st.sd)}</td>
    <td>${status}</td>
  </tr>`;
}
