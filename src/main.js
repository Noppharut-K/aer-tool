import { progressLabel } from './core/importData.js';
import './style.css';
import { LANG, setLang } from './utils/lang.js';
import { isClassic } from './utils/version.js';
import { TYPE_CFG } from './core/standards.js';
import { getDemoData, DEMO_STANDARDS, DEMO_REFMAP, DEMO_BASELINEMAP, DEMO_CUSTOM_CMP } from './data/demo.js';
import { getState, getStandards, addStandard, setRefMap, setBaselineMap, addCustomCmp, setStatsMethod, updateCmpSettings } from './core/state.js';
import { buildPage } from './ui/buildPage.js';
import { wireEvents, loadDemoInto, syncFileControls } from './ui/events.js';
import { renderDashboard } from './ui/renders.js';
import { downloadTemplate, doExport } from './ui/actions.js';
import { buildBioPage } from './ui/buildBioPage.js';
import { buildReportPage, refreshReportPage } from './ui/buildReportPage.js';

/** Fills in Standards/REF-Baseline/Custom Comparisons so every display
    condition (multi-tier exceedance, REF/Baseline % diffs, significance
    testing...) is visible right after Demo load, not just raw rows. Uses
    the real state.js mutators (not a bulk setStandards/setCustomCmp) so
    the "config version history" feature gets a natural add-trail too. */
function seedDemoConfig(t) {
  if (getStandards(t).length === 0) {
    (DEMO_STANDARDS[t] || []).forEach(entry => addStandard(t, entry));
  }
  // REF/Baseline and Custom Comparisons are already wiped by setRaw on
  // every load, so reapplying here is naturally idempotent — no guard needed.
  setRefMap(t, { ...DEMO_REFMAP[t] });
  setBaselineMap(t, { ...DEMO_BASELINEMAP[t] });
  // Baseline is only ever recorded for 2019 in this demo data, while
  // Location readings run 2020-2023 — the default "match same year" mode
  // would never find an overlap, so pin the default Location vs Baseline
  // format to 2019 too (mirrors the "Station vs Baseline" custom entry).
  updateCmpSettings(t, 'locBase', { yearMode: 'fixed', fixedYear: 2019 });
  (DEMO_CUSTOM_CMP[t] || []).forEach(entry => addCustomCmp(t, entry));
  setStatsMethod(t, 'ttest');
}

function loadDemo(t) {
  const data = getDemoData()[t];
  if (!data) return;
  loadDemoInto(t, data, {
    name: `Demo: ${TYPE_CFG[t].name}`,
  });
  seedDemoConfig(t);
}

function buildAndWire(t, el) {
  buildPage(t, el);
  wireEvents(t, { loadDemo, downloadTemplate, doExport });
  renderDashboard(t);
}

function openPage(t) {
  document.getElementById('page-home').style.display = 'none';
  document.querySelectorAll('.apage').forEach(p => p.classList.remove('show'));
  const el = document.getElementById('page-' + t);
  if (!el) return;
  if (!el.dataset.built) {
    if (t === 'bio') buildBioPage(el);
    else if (t === 'rpt') buildReportPage(el);
    else buildAndWire(t, el);
    el.dataset.built = '1';
  }
  el.classList.add('show');
}

function goHome() {
  buildHome();
  document.querySelectorAll('.apage').forEach(p => p.classList.remove('show'));
  document.getElementById('page-home').style.display = 'flex';
}

// ── Home events (delegated) ──────────────────────────────────────────────
document.querySelectorAll('.tc[data-tab]').forEach(card => {
  card.setAttribute('role', 'button');
  card.tabIndex = 0;
  card.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (!e.repeat) card.click();
    }
  });
  card.addEventListener('click', () => openPage(card.dataset.tab));
});

/* Aqueon is a separate page (aqueon/), so opening it in this tab discards
   whatever is loaded in AER, which keeps everything in memory only. Ask first
   when there is something to lose; a new tab (Cmd/Ctrl-click) is unaffected. */
function aerHasLoadedData() {
  const sea = getState('sea'), sed = getState('sed');
  const bio = Object.values(window.BIO || {}).some(m => m && m.raw && m.raw.length);
  const rpt = !!(window.RPT && window.RPT.doc);
  return !!((sea && sea.raw.length) || (sed && sed.raw.length) || bio || rpt);
}
document.getElementById('tc-aqueon')?.addEventListener('click', e => {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
  if (!aerHasLoadedData()) return;
  const msg = LANG === 'en'
    ? 'Opening Aqueon in this tab clears the data loaded in AER. Continue?'
    : 'การเปิด Aqueon ในแท็บนี้จะล้างข้อมูลที่โหลดไว้ใน AER ต้องการดำเนินการต่อหรือไม่';
  if (!confirm(msg)) e.preventDefault();
});

document.addEventListener('click', e => {
  if (e.target.closest('[data-back]')) goHome();
  if (e.target.closest('.theme-toggle')) toggleTheme();
});

// ── Lang toggle ───────────────────────────────────────────────────────────
function buildHome() {
  document.documentElement.lang = LANG;
  for (const t of ['sea', 'sed']) {
    const card = document.querySelector('.tc-' + t);
    card.querySelector('.tc-progress')?.remove();
    const state = getState(t);
    if (!state.raw.length) continue;
    const badge = document.createElement('span');
    badge.className = 'tc-progress';
    badge.textContent = progressLabel(state, LANG === 'en');
    badge.title = state.sourceName;
    card.append(badge);
  }
  const isEN = LANG === 'en';
  document.getElementById('home-title').textContent = isEN ? 'Environmental Data Analysis' : 'วิเคราะห์ข้อมูลสิ่งแวดล้อม';
  document.getElementById('home-sub').textContent = isEN ? 'systematically' : 'อย่างเป็นระบบ';
  document.getElementById('home-desc').textContent = isEN ? 'Select data type to analyze' : 'กรุณาเลือกประเภทข้อมูลสิ่งแวดล้อมที่ต้องการวิเคราะห์';
  const cards = {
    sea: { name: 'Seawater', subTH: 'Water quality · Standards · Trends', subEN: 'Water quality · Standards · Trends' },
    sed: { name: 'Sediment', subTH: 'Sediment quality · Standards · Trends', subEN: 'Sediment quality · Standards · Trends' },
    bio: { name: 'Biology', subTH: 'Benthos · Phyto · Zoo · Fish Larvae · Larvae', subEN: 'Benthos · Phyto · Zoo · Fish Larvae · Larvae' },
    rpt: { name: 'Report Check', subTH: 'ตรวจรายงาน · คำซ้ำ<br>คำผิด · เลขตาราง/รูป', subEN: 'Proofread reports<br>Repeats · Spelling · Numbering' },
  };
  document.querySelectorAll('.tc[data-tab]').forEach(card => {
    const cfg = cards[card.dataset.tab]; if (!cfg) return;
    const nameEl = card.querySelector('.tc-name');
    const subEl = card.querySelector('.tc-sub');
    if (nameEl) nameEl.textContent = cfg.name;
    if (subEl) subEl.innerHTML = isEN ? cfg.subEN : cfg.subTH;
  });
}

document.querySelectorAll('.lang-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    if (btn.dataset.lang === LANG) return;
    setLang(btn.dataset.lang);
    document.querySelectorAll('.lang-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    buildHome();
    document.querySelectorAll('.apage[data-built]').forEach(el => {
      const t = el.id.replace('page-', '');
      if (t === 'bio') return; // Bio doesn't need rebuild
      if (t === 'rpt') { refreshReportPage(); return; }
      el.innerHTML = '';
      delete el.dataset.built;
      buildAndWire(t, el);
      el.dataset.built = '1';
      syncFileControls(t);
      renderDashboard(t);
    });
  });
});

buildHome();

// ── Theme toggle ──────────────────────────────────────────────────────────
function initTheme() {
  const saved = localStorage.getItem('aer-theme');
  if (saved === 'dark') document.body.classList.add('dark');
  updateThemeBtn();
}

function toggleTheme() {
  document.body.classList.toggle('dark');
  localStorage.setItem('aer-theme', document.body.classList.contains('dark') ? 'dark' : 'light');
  updateThemeBtn();
}

function updateThemeBtn() {
  const isDark = document.body.classList.contains('dark');
  document.querySelectorAll('.theme-toggle').forEach(btn => {
    btn.textContent = isDark ? '☀ Light' : '☾ Dark';
  });
}

initTheme();

// Reveal the home page only once the selected UI is ready.
function revealHome() {
  document.getElementById('page-home').style.removeProperty('visibility');
}

if (isClassic()) {
  revealHome();
} else {
  import('./ui/v5.js').then(({ initV5 }) => initV5()).finally(revealHome);
}
