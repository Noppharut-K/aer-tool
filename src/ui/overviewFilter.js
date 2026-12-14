/**
 * overviewFilter.js — Project / Year / Location filter for Data Overview
 * (Sediment). Dropdown checklists above the KPI strip; Project appears only
 * when the file has more than one. The picks narrow what Data
 * Overview shows and exports: KPI strip, Summary by Location, the grouped
 * table and Export Excel. Comparison, REF/Baseline and Report keep every
 * year (trends need them), so they read getState(t).rows directly.
 */

import { LANG } from '../utils/lang.js';
import { getState } from '../core/state.js';
import { isViewHidden } from './buildPage.js';

export const OVF_TYPES = ['sed', 'sea'];

const natural = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
/* rows with no Project read '—' (e.g. reference stations) */
const show = (v, isEN) => v === '—' ? (isEN ? '(none)' : '(ไม่ระบุ)') : v;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* per tab: { sig, vals: {proj: [...], yr: [...], loc: [...]}, pick: {proj|yr|loc: Set|null} } — null = all.
   Each key is also the row field it filters on. */
const FLT = {};
const FIELDS = [
  { k: 'proj', th: 'Project', en: 'Project' },
  { k: 'yr', th: 'ปี', en: 'Year' },
  { k: 'loc', th: 'Location', en: 'Location' },
];
const NO_PICK = () => Object.fromEntries(FIELDS.map(F => [F.k, null]));
/* Project shows only when the file has more than one; Year and Location always */
const shown = f => FIELDS.filter(F => F.k !== 'proj' || f.vals.proj.length > 1);

/** Rows of this tab that pass the Year / Location picks */
export function filteredRows(t) {
  return applyPicks(t, getState(t).rows);
}

/** Below-detection readings left out of the calculations, under the same picks */
export function filteredBdl(t) {
  return applyPicks(t, getState(t).bdlSkipped || []);
}

/** Rows under the Project pick only — for comparisons that need every year and location */
export function projectRows(t) {
  return applyPicks(t, getState(t).rows, ['proj']);
}

/** Below-detection readings under the Project pick only */
export function projectBdl(t) {
  return applyPicks(t, getState(t).bdlSkipped || [], ['proj']);
}

function applyPicks(t, rows, keys = null) {
  const f = FLT[t];
  if (!OVF_TYPES.includes(t) || !f || !isFiltered(t)) return rows;
  const on = FIELDS.filter(F => f.pick[F.k] && (!keys || keys.includes(F.k)));
  if (!on.length) return rows;
  return rows.filter(r => on.every(F => f.pick[F.k].has(String(r[F.k]))));
}

/** "Project: … · Year: 2023 · Location: Loc-A, Loc-B" for print headers, or '' when nothing is filtered */
export function filterText(t, isEN) {
  const f = FLT[t];
  if (!OVF_TYPES.includes(t) || !f || !isFiltered(t)) return '';
  return shown(f).map(F => {
    const pick = f.pick[F.k];
    const txt = !pick ? (isEN ? 'All' : 'ทั้งหมด') : f.vals[F.k].filter(v => pick.has(v)).join(', ') || (isEN ? 'None' : 'ไม่ได้เลือก');
    return (isEN ? F.en : F.th) + ': ' + txt;
  }).join(' · ');
}

/** True while some year or location is left out */
export function isFiltered(t) {
  const f = FLT[t];
  return !!(f && FIELDS.some(F => f.pick[F.k]));
}

export function savedPicks(t) {
  return structuredClone(FLT[t]?.pick ?? NO_PICK());
}

export function restorePicks(t, pick) {
  FLT[t] = { raw: getState(t).raw, pick: pick ?? NO_PICK() };
}

function valuesOf(t) {
  const rows = getState(t).rows;
  return Object.fromEntries(FIELDS.map(F => [F.k, [...new Set(rows.map(r => r[F.k]).filter(v => v != null).map(String))].sort(natural)]));
}

function label(f, k, isEN) {
  const all = f.vals[k], pick = f.pick[k];
  if (!pick) return isEN ? 'All' : 'ทั้งหมด';
  if (!pick.size) return isEN ? 'None' : 'ไม่ได้เลือก';
  const chosen = all.filter(v => pick.has(v));
  return chosen.length <= 2 ? chosen.map(v => show(v, isEN)).join(', ') : (isEN ? `${chosen.length} of ${all.length}` : `${chosen.length} จาก ${all.length}`);
}

/** Draw the filter bar (once per dataset — later calls only refresh labels,
    so an open dropdown stays open while the page below re-renders). */
export function renderOverviewFilter(t, onChange) {
  const el = document.getElementById(`${t}-ovf`);
  if (!el) return;
  const state = getState(t);
  if (FLT[t]?.raw !== state.raw) delete FLT[t];
  if (!OVF_TYPES.includes(t) || !state.analyzed || !state.rows.length) { el.innerHTML = ''; return; }
  const isEN = LANG === 'en';
  const vals = valuesOf(t);
  const sig = JSON.stringify(vals);
  let f = FLT[t];
  if (!f || f.sig !== sig) {
    /* new data: keep picks that still exist, drop the rest */
    const keep = k => {
      const old = f && f.pick[k];
      if (!old) return null;
      const s = new Set(vals[k].filter(v => old.has(v)));
      return s.size === vals[k].length ? null : s;
    };
    f = FLT[t] = { raw: state.raw, sig, vals, pick: Object.fromEntries(FIELDS.map(F => [F.k, keep(F.k)])) };
    el.innerHTML = '';
  }
  if (el.firstChild && el.dataset.lang === LANG) { refreshLabels(t); return; }
  el.dataset.lang = LANG;

  el.innerHTML = `<div class="ovf-bar">
    <span class="ovf-title"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="22 3 2 3 10 12.5 10 19 14 21 14 12.5 22 3"/></svg>${isEN ? 'Filter' : 'ตัวกรอง'}</span>
    ${shown(f).map(F => `<div class="field-picker ovf-field" data-k="${F.k}">
      <button type="button" class="btn ovf-btn" aria-haspopup="true" aria-expanded="false">${isEN ? F.en : F.th}: <b class="ovf-val"></b>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:11px;height:11px"><polyline points="6 9 12 15 18 9"/></svg></button>
      <div class="field-popover ovf-pop">
        ${f.vals[F.k].length > 6 ? `<input type="search" class="ovf-q" placeholder="${isEN ? 'Search…' : 'ค้นหา…'}" autocomplete="off">` : ''}
        <div class="ovf-acts"><button type="button" data-act="all">${isEN ? 'Select all' : 'เลือกทั้งหมด'}</button><button type="button" data-act="none">${isEN ? 'Clear' : 'ล้าง'}</button></div>
        <div class="ovf-list" role="group" aria-label="${isEN ? F.en : F.th}">
          ${f.vals[F.k].map(v => `<label><input type="checkbox" value="${esc(v)}"> <span>${esc(show(v, isEN))}</span></label>`).join('')}
          <div class="ovf-empty" hidden>${isEN ? 'No match' : 'ไม่พบ'}</div>
        </div>
      </div>
    </div>`).join('')}
    <button type="button" class="ovf-reset" hidden>${isEN ? 'Show everything' : 'ล้างตัวกรอง'}</button>
    <span class="ovf-note" hidden>${isEN ? 'Comparison, REF/Baseline and Report still use every project, year and location.' : 'แท็บเปรียบเทียบ, REF/Baseline และรายงาน ยังใช้ข้อมูลทุก Project ทุกปีทุก Location'}</span>
  </div>`;

  const apply = () => { refreshLabels(t); onChange(); };
  el.querySelectorAll('.ovf-field').forEach(box => {
    const k = box.dataset.k, btn = box.querySelector('.ovf-btn'), pop = box.querySelector('.ovf-pop');
    const boxes = () => [...pop.querySelectorAll('.ovf-list input')];
    const setPick = () => {
      const on = boxes().filter(cb => cb.checked).map(cb => cb.value);
      FLT[t].pick[k] = on.length === FLT[t].vals[k].length ? null : new Set(on);
      apply();
    };
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const open = !pop.classList.contains('open');
      el.querySelectorAll('.ovf-pop.open').forEach(p => { p.classList.remove('open'); p.previousElementSibling.setAttribute('aria-expanded', 'false'); });
      pop.classList.toggle('open', open);
      btn.setAttribute('aria-expanded', String(open));
      if (open) pop.querySelector('.ovf-q')?.focus();
    });
    pop.addEventListener('change', e => { if (e.target.matches('.ovf-list input')) setPick(); });
    pop.addEventListener('click', e => {
      const a = e.target.closest('[data-act]');
      if (!a) return;
      boxes().filter(cb => !cb.parentElement.hidden).forEach(cb => { cb.checked = a.dataset.act === 'all'; });
      setPick();
    });
    const q = pop.querySelector('.ovf-q');
    if (q) q.addEventListener('input', () => {
      const s = q.value.trim().toLowerCase();
      boxes().forEach(cb => { cb.parentElement.hidden = !!s && !cb.value.toLowerCase().includes(s); });
      pop.querySelector('.ovf-empty').hidden = boxes().some(cb => !cb.parentElement.hidden);
    });
  });
  el.querySelector('.ovf-reset').addEventListener('click', () => { FLT[t].pick = NO_PICK(); apply(); });
  refreshLabels(t);
}

function refreshLabels(t) {
  const el = document.getElementById(`${t}-ovf`), f = FLT[t];
  if (!el || !f) return;
  const isEN = LANG === 'en';
  el.querySelectorAll('.ovf-field').forEach(box => {
    const k = box.dataset.k;
    box.querySelector('.ovf-val').textContent = label(f, k, isEN);
    box.querySelector('.ovf-btn').classList.toggle('on', !!f.pick[k]);
    box.querySelectorAll('.ovf-list input').forEach(cb => { cb.checked = !f.pick[k] || f.pick[k].has(cb.value); });
  });
  const on = isFiltered(t);
  el.querySelector('.ovf-reset').hidden = !on;
  /* the note only matters while the trend tabs are on the page */
  el.querySelector('.ovf-note').hidden = !on || ['refmap', 'comparison', 'report'].every(v => isViewHidden(t, v));
}

/* close an open dropdown on an outside click or Escape (registered once) */
document.addEventListener('click', e => {
  document.querySelectorAll('.ovf-pop.open').forEach(p => {
    if (!p.closest('.ovf-field').contains(e.target)) { p.classList.remove('open'); p.previousElementSibling.setAttribute('aria-expanded', 'false'); }
  });
});
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  document.querySelectorAll('.ovf-pop.open').forEach(p => { p.classList.remove('open'); p.previousElementSibling.setAttribute('aria-expanded', 'false'); p.previousElementSibling.focus(); });
});
