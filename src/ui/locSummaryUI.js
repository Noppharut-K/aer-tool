/**
 * locSummaryUI.js — Data Overview card "Location summary" (Sediment): one
 * row per Location with its years, stations, parameters, the standards set
 * for them, and what exceeded where. Data from getLocationOverview
 * (core/report.js). The card can be folded; that choice is kept per browser.
 */

import { LANG } from '../utils/lang.js';
import { getState } from '../core/state.js';
import { getLocationOverview } from '../core/report.js';
import { fmtVal } from '../core/analysis.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const FOLD_KEY = t => 'aer-locsum-fold-' + t;
const folded = t => { try { return localStorage.getItem(FOLD_KEY(t)) === '1'; } catch (e) { return false; } };

export const LOCSUM_TYPES = ['sed'];

const yearsText = ys => !ys.length ? '—' : ys.length === 1 ? String(ys[0]) : ys.length === ys[ys.length - 1] - ys[0] + 1 ? ys[0] + '–' + ys[ys.length - 1] : ys.join(', ');
function stdName(s, isEN) {
  const name = [s.source, s.tier].filter(Boolean).join(' · ');
  return name || (isEN ? 'Standard (no source given)' : 'มาตรฐาน (ไม่ได้ระบุแหล่งที่มา)');
}
const limitText = (s, isEN) => (s.direction === 'min' ? (isEN ? '≥ ' : 'ไม่ต่ำกว่า ') : (isEN ? '≤ ' : 'ไม่เกิน ')) + s.value + (s.unit ? ' ' + s.unit : '');

/** Plain-text lines of one Location, shared by the card and the Excel sheet */
export function locSummaryRows(t, isEN, rows) {
  return getLocationOverview(t, rows).map(L => ({
    L,
    stdText: L.standards.map(s => stdName(s, isEN) + ' (' + s.params.length + ' parameter)').join('; '),
    exText: L.exceeding.map(e => e.pk + ' [' + e.stds.map(s => stdName(s, isEN) + ' ' + limitText(s, isEN)).join(', ') + ']: ' +
      e.stations.map(s => s.st + ' ' + fmtVal(s.val) + (s.tier ? ' ' + s.tier : '') + (s.years.length ? ' (' + s.years.join(', ') + ')' : '')).join(', ')).join('; '),
  }));
}

export function renderLocSummary(t, rows) {
  const el = document.getElementById(`${t}-locsum`);
  if (!el) return;
  const state = getState(t);
  if (!LOCSUM_TYPES.includes(t) || !state.analyzed || !state.rows.length) { el.innerHTML = ''; return; }
  const isEN = LANG === 'en';
  const list = getLocationOverview(t, rows);
  if (!list.length) {
    el.innerHTML = `<div class="locsum"><div class="locsum-hd"><b>${isEN ? 'Summary by Location' : 'สรุปราย Location'}</b>
      <span class="locsum-meta">${isEN ? 'Nothing matches the filter — pick at least one year and one location.' : 'ไม่มีข้อมูลตามตัวกรอง — เลือกอย่างน้อย 1 ปี และ 1 Location'}</span></div></div>`;
    return;
  }
  const isFolded = folded(t);
  const nEx = list.filter(L => L.exceeding.length).length;
  const anyStd = list.some(L => L.withStd);

  const head = `<div class="locsum-hd">
      <button type="button" class="locsum-toggle" aria-expanded="${!isFolded}">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><polyline points="6 9 12 15 18 9"/></svg>
        <b>${isEN ? 'Summary by Location' : 'สรุปราย Location'}</b>
      </button>
      <span class="locsum-meta">${list.length} Location${anyStd ? ' · ' + (isEN ? `${nEx} with exceedances` : `เกินมาตรฐาน ${nEx} Location`) : ''}</span>
    </div>`;

  const rowsHtml = list.map(L => {
    const stList = L.stations.length > 8 ? L.stations.slice(0, 8).join(', ') + ' …' : L.stations.join(', ');
    const stds = L.standards.length
      ? L.standards.map(s => `<div class="locsum-std"><span>${esc(stdName(s, isEN))}</span><span class="locsum-sub">${s.params.length} parameter</span></div>`).join('')
      : `<span class="locsum-sub">${isEN ? 'No standard set' : 'ยังไม่ได้ตั้งมาตรฐาน'}</span>`;
    let ex;
    if (!L.withStd) ex = `<span class="locsum-sub">—</span>`;
    else if (!L.exceeding.length) ex = `<span class="chip chip-ok">${isEN ? 'None exceeded' : 'ไม่เกินมาตรฐาน'}</span>`;
    else ex = `<div class="locsum-exn"><span class="chip chip-exceed">${isEN ? `${L.exceeding.length} parameter(s)` : `เกิน ${L.exceeding.length} parameter`}</span></div>` +
      L.exceeding.map(e => `<div class="locsum-ex"><b>${esc(e.pk)}</b>` +
        `<span class="locsum-sub">${e.stds.map(s => esc(stdName(s, isEN)) + ' ' + esc(limitText(s, isEN))).join(' / ')}</span>` +
        `<div class="locsum-sts">${e.stations.map(s => `<span class="locsum-st${s.severe ? '' : ' mild'}" title="${esc(s.st)}${s.tier ? ' · ' + esc(s.tier) : ''} · ${fmtVal(s.val)}${e.unit ? ' ' + esc(e.unit) : ''}${s.years.length ? ' · ' + s.years.join(', ') : ''}">${esc(s.st)} <i>${fmtVal(s.val)}</i>${s.years.length && s.years.length < L.years.length ? ` <em>(${s.years.join(', ')})</em>` : ''}</span>`).join('')}</div></div>`).join('');
    return `<tr${L.exceeding.length ? ' class="row-exceed"' : ''}>
      <td class="locsum-loc">${esc(L.loc)}</td>
      <td class="locsum-yr">${esc(yearsText(L.years))}</td>
      <td class="locsum-n">${L.stations.length}<div class="locsum-sub" title="${esc(L.stations.join(', '))}">${esc(stList)}</div></td>
      <td class="locsum-n">${L.params.length}<div class="locsum-sub">${isEN ? `${L.withStd} with a standard` : `มีมาตรฐาน ${L.withStd}`}</div></td>
      <td class="locsum-stdc">${stds}</td>
      <td>${ex}</td>
    </tr>`;
  }).join('');

  el.innerHTML = `<div class="locsum${isFolded ? ' folded' : ''}">${head}
    <div class="locsum-body">${anyStd ? '' : `<p class="locsum-note">${isEN ? 'No standards set yet — add them in the Standards tab to see which parameters exceed.' : 'ยังไม่ได้ตั้งมาตรฐาน — เพิ่มได้ที่แท็บ "มาตรฐานอ้างอิง" แล้วตารางนี้จะบอกว่า parameter ไหนเกินที่ Station ใด'}</p>`}
      <div class="table-scroll"><table class="report-table locsum-table">
        <thead><tr><th>Location</th><th>${isEN ? 'Year' : 'ปี'}</th><th>Station</th><th>Parameter</th><th>${isEN ? 'Standards used' : 'มาตรฐานที่ใช้'}</th><th>${isEN ? 'Exceeding (station · value)' : 'เกินมาตรฐาน (Station · ค่า)'}</th></tr></thead>
        <tbody>${rowsHtml}</tbody>
      </table></div>
      ${anyStd ? `<p class="locsum-legend">${isEN ? 'Each station shows its worst reading · red = over the strictest tier (e.g. Critical), amber = over a lower tier (e.g. Watch) · (years) = only those years exceeded; no years means every year the Location was sampled.' : 'แต่ละ Station แสดงค่าที่เกินมากที่สุด · สีแดง = เกินระดับสูงสุด (เช่น Critical) สีส้ม = เกินระดับรอง (เช่น Watch) · (ปี) = เกินเฉพาะปีนั้น ถ้าไม่มีวงเล็บ แปลว่าเกินทุกปีที่มีการเก็บตัวอย่างของ Location นั้น'}</p>` : ''}
    </div></div>`;

  el.querySelector('.locsum-toggle').addEventListener('click', () => {
    const nowFolded = !el.querySelector('.locsum').classList.contains('folded');
    try { localStorage.setItem(FOLD_KEY(t), nowFolded ? '1' : '0'); } catch (e) { /* private mode */ }
    el.querySelector('.locsum').classList.toggle('folded', nowFolded);
    el.querySelector('.locsum-toggle').setAttribute('aria-expanded', String(!nowFolded));
  });
}
