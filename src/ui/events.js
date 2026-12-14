import { wireProjects } from './workspace.js';
import { flushPending } from './recovery.js';
import { readRows, moduleRows } from '../core/importData.js';
/**
 * events.js — wires up all event handlers for the redesigned sea/sed pages
 */

import { LANG } from '../utils/lang.js';
import {
  getState, setRaw, getParamCols, resolveCanonical, getColMap, getColVal,
  setStandards, setRefMap, setBaselineMap, setDepthSummaryMethod, setCmpSettings, setCustomCmp,
  setBdlMethod, getBdlMethod, setExpectedReplicates, getExpectedReplicates,
} from '../core/state.js';
import { showColumnMappingScreen, exportConfigTemplate, importConfigTemplate } from './columnMapping.js';
import { renderDashboard } from './renders.js';
import { isNumericValue, parseBdl } from '../core/analysis.js';
import { renderStandardsUI } from './standardsUI.js';
import { renderRefBaselineUI } from './refBaselineUI.js';
import { renderComparisonUI } from './comparisonUI.js';
import { renderReportUI } from './reportUI.js';
import { runAnalysis } from '../core/runAnalysis.js';

export function setSt(t, msg, kind = 'idle') {
  // Lightweight status surface — currently just console; command bar shows
  // file/mapping state directly, so a persistent status bar isn't needed
  // in the new layout. Kept as a hook for future toast-style messages.
  if (kind === 'err') console.error(`[${t}]`, msg);
}

// ── File / demo loading ──────────────────────────────────────────────────

export function syncFileControls(t) {
  const state = getState(t);
  const en = LANG === 'en';
  const node = id => document.getElementById(t + '-' + id);
  const mapped = !!state.colMap;
  if (node('bdl-method')) node('bdl-method').value = state.bdlMethod;
  if (node('expected-reps')) node('expected-reps').value = state.expectedReplicates;
  node('cmd-file').style.display = node('cmd-map').style.display = state.raw.length ? 'flex' : 'none';
  node('file-name').textContent = state.sourceName;
  node('file-meta').textContent = state.raw.length + (en ? ' rows · ' : ' แถว · ') + state.cols.length + (en ? ' columns' : ' คอลัมน์');
  node('cmd-map-text').textContent = mapped ? (en ? 'Columns mapped' : 'จับคู่คอลัมน์แล้ว') : (en ? 'Pending' : 'รอจับคู่');
  node('cmd-map').querySelector('a').textContent = mapped ? (en ? 'Edit' : 'แก้ไข') : (en ? 'Map columns' : 'จับคู่คอลัมน์');
  node('btn-importcfg').disabled = !state.raw.length;
  node('btn-run').disabled = node('btn-exportcfg').disabled = !mapped;
  node('btn-export').disabled = !state.analyzed;
  if (mapped) runDQ(t);
  else node('dq-wrap').replaceChildren();
}

function analyzeMapped(t) {
  runAnalysis(t);
  syncFileControls(t);
  renderDashboard(t);
}

function loadRows(t, data, name) {
  if (!data.length) {
    alert(LANG === 'en' ? 'No data rows in the first sheet.' : 'ไม่พบแถวข้อมูลในชีตแรก');
    return;
  }
  flushPending(t);
  setRaw(t, data, name);
  document.querySelector('#page-' + t + ' .view-nav-btn')?.click();
  syncFileControls(t);
  renderDashboard(t);
  showColumnMappingScreen(t, { onConfirm: () => analyzeMapped(t) });
}

const pending = new Map();
export async function handleFile(t, file) {
  if (!file) return;
  const request = Symbol();
  pending.set(t, request);
  try {
    const buffer = await file.arrayBuffer();
    if (pending.get(t) !== request) return;
    const all = readRows(XLSX, file.name, buffer);
    const selected = moduleRows(all, t);
    const label = t === 'sea' ? 'Seawater' : 'Sediment';
    if (selected !== all && !confirm(LANG === 'en'
      ? `This file contains both Seawater and Sediment. Import only ${label} (${selected.length} of ${all.length} rows) to keep units separate?`
      : `ไฟล์มีทั้งน้ำทะเลและตะกอน ต้องการนำเข้าเฉพาะ ${label} จำนวน ${selected.length} จาก ${all.length} แถว เพื่อแยกหน่วยวัดหรือไม่`)) return;
    loadRows(t, selected, file.name);
  } catch (err) {
    if (pending.get(t) === request) alert((LANG === 'en' ? 'Load failed: ' : 'ไม่สามารถนำเข้าไฟล์ได้: ') + err.message);
  }
}

export function loadDemoInto(t, data, meta) {
  pending.delete(t);
  loadRows(t, data, meta.name);
}

// ── Data Quality check ───────────────────────────────────────────────────

const BDL_METHOD_LABEL = {
  exclude: { th: 'ไม่นำมาคำนวณ', en: 'Leave them out' },
  zero: { th: 'ใช้ค่า 0', en: 'Use 0' },
  half: { th: 'ใช้ครึ่งหนึ่งของ MRL', en: 'Use ½ MRL' },
  full: { th: 'ใช้ค่า MRL', en: 'Use the MRL' },
};

/* readings below the MRL ("<0.01", "ND" …): say how many, and let the user
   choose right here how they enter the calculations (same setting as the
   "ค่า < MRL" picker in the table toolbar) */
function bdlNoteHtml(t, count, method, isEN) {
  if (!count) return '';
  const opts = Object.entries(BDL_METHOD_LABEL).map(([v, l]) => `<option value="${v}"${v === method ? ' selected' : ''}>${isEN ? l.en : l.th}</option>`).join('');
  return `<div class="dq-item dq-mrl">${isEN
    ? `${count} reading(s) below the MRL (e.g. "<0.01", "ND") · in calculations:`
    : `พบค่าต่ำกว่า MRL (เช่น "<0.01", "ND") จำนวน ${count} รายการ · การคำนวณ:`}
    <select class="dq-mrl-pick" data-t="${t}" aria-label="${isEN ? 'Readings below the MRL' : 'ค่าต่ำกว่า MRL'}">${opts}</select></div>`;
}
document.addEventListener('change', e => {
  const pick = e.target.closest('.dq-mrl-pick');
  if (!pick) return;
  const sel = document.getElementById(`${pick.dataset.t}-bdl-method`);
  if (sel) { sel.value = pick.value; sel.dispatchEvent(new Event('change')); }
});

export function runDQ(t) {
  const state = getState(t);
  const wrap = document.getElementById(`${t}-dq-wrap`);
  if (!wrap || !state.raw.length) return;
  const isEN = LANG === 'en';
  const bdlMethod = getBdlMethod(t);
  const layout = getColMap(t)?.layout || 'wide';
  const issues = [];
  let bdlCount = 0;

  if (layout === 'long') {
    const colParamName = getColVal(t, 'paramName');
    const colValue = getColVal(t, 'value');
    const nonNumByParam = {};
    state.raw.forEach((r, i) => {
      const v = colValue ? r[colValue] : null;
      if (v == null || v === '') return;
      if (parseBdl(v)) { bdlCount++; return; }
      if (!isNumericValue(v)) {
        const pk = colParamName && r[colParamName] != null ? String(r[colParamName]).trim() : (isEN ? 'Unknown' : 'ไม่ทราบ');
        (nonNumByParam[pk] ??= []).push({ row: i + 2, val: v });
      }
    });
    Object.entries(nonNumByParam).forEach(([pk, nonNum]) => issues.push({ col: pk, samples: nonNum.slice(0, 3) }));
  } else {
    const paramCols = getParamCols(t);
    paramCols.forEach(col => {
      const nonNum = [];
      state.raw.forEach((r, i) => {
        const v = r[col];
        if (v == null || v === '') return;
        if (parseBdl(v)) { bdlCount++; return; }
        if (!isNumericValue(v)) nonNum.push({ row: i + 2, val: v });
      });
      if (nonNum.length) issues.push({ col: resolveCanonical(t, col), samples: nonNum.slice(0, 3) });
    });
  }

  const bdlNote = bdlNoteHtml(t, bdlCount, bdlMethod, isEN);

  // Replicate-count check — needs the fully unpivoted rows (pk/st/yr/wl
  // already resolved for both layouts), so it only has data once runCore()
  // has run at least once; harmless no-op before that (dupGroups stays empty).
  const expectedReps = getExpectedReplicates(t);
  const repGroups = {};
  state.rows.forEach(r => {
    const key = [r.pk, r.st, r.yr, t === 'sea' ? r.wl : ''].join('||');
    (repGroups[key] ??= []).push(r);
  });
  const dupGroups = Object.values(repGroups).filter(g => g.length > expectedReps);
  const dupNote = dupGroups.length ? `<div class="dq-item">${isEN
    ? `Unexpected duplicate readings found (expected ${expectedReps} per Parameter/Station/Year${t === 'sea' ? '/Depth' : ''}):`
    : `ตรวจพบจำนวนตัวอย่างซ้ำ (replicate) มากกว่าที่กำหนดไว้ (คาดการณ์ไว้ ${expectedReps} ตัวอย่างต่อกลุ่ม Parameter + Station + ปี${t === 'sea' ? ' + ความลึก' : ''}):`}<br>
    ${dupGroups.slice(0, 8).map(g => {
      const r0 = g[0];
      const depthPart = t === 'sea' && r0.wl ? ` · ${r0.wl}` : '';
      return `${r0.pk} · ${r0.st} · ${isEN ? '' : 'ปี '}${r0.yr}${depthPart} — ${isEN ? '' : 'พบ '}${g.length} ${isEN ? 'readings' : 'ค่า'}`;
    }).join('<br>')}
    ${dupGroups.length > 8 ? (isEN ? `<br>+${dupGroups.length - 8} more group(s)` : `<br>และอีก ${dupGroups.length - 8} กลุ่มที่มีลักษณะเดียวกัน`) : ''}
  </div>` : '';

  if (!issues.length && !dupGroups.length) {
    wrap.innerHTML = `<div class="dq-wrap dq-ok"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"/></svg>${isEN ? 'Data quality check passed — no issues' : 'ข้อมูลผ่านการตรวจสอบคุณภาพแล้ว ไม่พบข้อบกพร่อง'}${bdlNote}</div>`;
    return;
  }
  wrap.innerHTML = `<div class="dq-wrap dq-warn">
    <div class="dq-title"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>${isEN ? 'Data quality issues found' : 'ตรวจพบข้อบกพร่องด้านคุณภาพข้อมูล'}</div>
    ${issues.length ? `<div class="dq-item">${isEN ? 'Non-numeric values:' : 'รายการค่าที่ไม่อยู่ในรูปแบบตัวเลข:'}<br>${issues.map(i => `<b>${i.col}</b>: ${i.samples.map(s => `${isEN ? 'row' : 'แถว'} ${s.row} = "${s.val}"`).join(', ')}`).join('<br>')}</div>` : ''}
    ${dupNote}
    ${bdlNote}
  </div>`;
}

// ── Field-picker popover ─────────────────────────────────────────────────

const FP_PRESETS = {
  overview: [],
  location: ['year', 'loc'],
  station: ['st'],
};

function wireFieldPicker(t) {
  const btn = document.querySelector(`[data-fp-toggle="${t}"]`);
  const popover = document.getElementById(`${t}-fp-popover`);
  if (!btn || !popover) return;
  btn.addEventListener('click', e => { e.stopPropagation(); popover.classList.toggle('open'); });
  document.addEventListener('click', e => {
    if (popover.classList.contains('open') && !popover.contains(e.target) && e.target !== btn) popover.classList.remove('open');
  });
  popover.querySelectorAll('.fp-check').forEach(cb => cb.addEventListener('change', () => renderDashboard(t)));
  popover.querySelectorAll('.fp-preset').forEach(btn => btn.addEventListener('click', () => {
    const fields = FP_PRESETS[btn.dataset.preset] || [];
    popover.querySelectorAll('.fp-check').forEach(cb => { cb.checked = fields.includes(cb.value); });
    renderDashboard(t);
  }));
}

// ── "Template & settings" dropdown in the command bar ────────────────────

function wireCmdMenu(t) {
  const btn = document.querySelector(`[data-cmdmenu-toggle="${t}"]`);
  const pop = document.getElementById(`${t}-cmdmenu`);
  if (!btn || !pop) return;
  const setOpen = open => { pop.classList.toggle('open', open); btn.setAttribute('aria-expanded', String(open)); };
  btn.addEventListener('click', e => { e.stopPropagation(); setOpen(!pop.classList.contains('open')); });
  pop.querySelectorAll('.cmd-menu-item').forEach(item => item.addEventListener('click', () => setOpen(false)));
  document.addEventListener('click', e => { if (pop.classList.contains('open') && !pop.contains(e.target) && !btn.contains(e.target)) setOpen(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && pop.classList.contains('open')) { setOpen(false); btn.focus(); } });
}

// ── View nav (Data Overview / Standards) ─────────────────────────────────

function wireViewNav(t) {
  document.querySelectorAll(`#page-${t} .view-nav-btn`).forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll(`#page-${t} .view-nav-btn`).forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      document.querySelectorAll(`#page-${t} .view-pane`).forEach(p => p.classList.remove('active'));
      document.getElementById(`${t}-view-${btn.dataset.viewBtn}`).classList.add('active');
      const titleEl = document.getElementById(`${t}-view-title`);
      if (titleEl) titleEl.textContent = btn.textContent.trim();
      if (btn.dataset.viewBtn === 'standards') renderStandardsUI(t);
      if (btn.dataset.viewBtn === 'refmap') renderRefBaselineUI(t);
      if (btn.dataset.viewBtn === 'comparison') renderComparisonUI(t);
      if (btn.dataset.viewBtn === 'report') renderReportUI(t);
    });
  });
}

// ── Main wiring entry point ──────────────────────────────────────────────

export function wireEvents(t, { loadDemo, downloadTemplate, doExport }) {
  const el = document.getElementById(`page-${t}`);
  if (!el) return;

  wireProjects(t, () => {
    pending.delete(t);
    el.querySelector('[data-view-btn="dashboard"]').click();
    runAnalysis(t);
    syncFileControls(t);
    renderDashboard(t);
  });
  const fi = document.getElementById(`${t}-fi`);
  fi.addEventListener('change', () => { handleFile(t, fi.files[0]); fi.value = ''; });
  document.getElementById(`${t}-btn-upload`).addEventListener('click', () => fi.click());

  el.querySelectorAll(`[data-demo="${t}"]`).forEach(btn => btn.addEventListener('click', () => loadDemo(t)));
  el.querySelectorAll(`[data-template="${t}"]`).forEach(btn => btn.addEventListener('click', () => downloadTemplate(t)));
  el.querySelectorAll(`[data-export="${t}"]`).forEach(btn => btn.addEventListener('click', () => doExport(t)));

  el.querySelectorAll(`[data-run="${t}"]`).forEach(btn => btn.addEventListener('click', () => {
    runAnalysis(t, () => renderDashboard(t));
    runDQ(t);
    document.getElementById(`${t}-btn-export`).disabled = !getState(t).analyzed;
  }));

  el.querySelectorAll(`[data-editmap="${t}"]`).forEach(a => a.addEventListener('click', e => {
    e.preventDefault();
    showColumnMappingScreen(t, {
      prefill: getState(t).colMap,
      onConfirm: () => analyzeMapped(t),
    });
  }));

  el.querySelectorAll(`[data-exportcfg="${t}"]`).forEach(btn => btn.addEventListener('click', () => exportConfigTemplate(t)));
  el.querySelectorAll(`[data-importcfg="${t}"]`).forEach(btn => btn.addEventListener('click', () => document.getElementById(`${t}-importmap-fi`)?.click()));
  document.getElementById(`${t}-importmap-fi`)?.addEventListener('change', e => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    importConfigTemplate(t, f, (draft, json) => {
      showColumnMappingScreen(t, {
        prefill: draft,
        onConfirm: () => {
          if (json.standardsLibrary) setStandards(t, json.standardsLibrary);
          if (json.refMap) setRefMap(t, json.refMap);
          if (json.baselineMap) setBaselineMap(t, json.baselineMap);
          if (json.depthSummaryMethod) setDepthSummaryMethod(t, json.depthSummaryMethod);
          if (json.cmpSettings) setCmpSettings(t, json.cmpSettings);
          if (json.customCmp) setCustomCmp(t, json.customCmp);
          analyzeMapped(t);
        },
      });
    });
  });

  document.getElementById(`${t}-outlier`)?.addEventListener('input', () => renderDashboard(t));
  document.getElementById(`${t}-bdl-method`)?.addEventListener('change', e => {
    setBdlMethod(t, e.target.value);
    runAnalysis(t, () => renderDashboard(t));
    runDQ(t);
  });
  document.getElementById(`${t}-expected-reps`)?.addEventListener('change', e => {
    setExpectedReplicates(t, Math.max(1, parseInt(e.target.value, 10) || 1));
    runDQ(t);
  });
  wireFieldPicker(t);
  wireCmdMenu(t);
  wireViewNav(t);

  // Language switches rebuild the controls but reuse this page element.
  if (el.dataset.analysisEvents) return;
  el.dataset.analysisEvents = '1';
  window.addEventListener('aer-standards-changed', e => {
    if (e.detail?.t !== t) return;
    runAnalysis(t, () => renderDashboard(t));
  });

  window.addEventListener('aer-refmap-changed', e => {
    if (e.detail?.t !== t) return;
    const comparisonPane = document.getElementById(`${t}-view-comparison`);
    if (comparisonPane?.classList.contains('active')) renderComparisonUI(t);
  });
}
