/**
 * state.js — per-tab application state (sea / sed)
 *
 * Rebuilt fresh for the redesigned Tab 1. No config persists to
 * localStorage — everything here resets when the tab's data is replaced
 * or the page reloads (per the client's explicit "reset every time,
 * export/import a template instead" decision).
 */

import { sortStdEntriesBySeverity } from './analysis.js';

/** @typedef {Object} StdEntry
 * @property {string} id
 * @property {string} parameter   - canonical parameter name (matches a raw column, case-sensitive as typed)
 * @property {'max'|'min'} direction - value is a maximum not to exceed, or a minimum not to fall below
 * @property {number} value
 * @property {string} unit
 * @property {string} source      - free text: standard name / issuing body
 * @property {?number} decimals   - display precision override for this parameter, null = auto
 * @property {string} tier        - free-text severity label ("Watch"/"Critical"/...); '' = untiered,
 *                                   the single standard for this parameter. Multiple entries may share
 *                                   a parameter, one per distinct tier — see getStandardsFor.
 */

/** @typedef {Object} TabState
 * @property {any[]}    raw       - Raw rows from uploaded file / demo
 * @property {string[]} cols      - Column names from the uploaded file
 * @property {?Object}  colMap    - Confirmed column mapping, null until confirmed (see columnMapping.js)
 * @property {any[]}    rows      - Processed long-format analysis rows
 * @property {boolean}  analyzed  - Whether runCore() has completed
 * @property {StdEntry[]} standards - User-entered standards library, starts empty
 */

function genHistId() {
  return 'hist_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

/** Append a snapshot-based history entry. `before`/`after` are the full
    array (standards or customCmp) as it stood immediately before/after
    this action. On the very first tracked edit of a session, this lazily
    seeds entry 0 with `before` (action: 'start') so a revert can always
    reach "how things looked before any edits" — no separate seeding step
    is needed anywhere else. Entries never carry display text (state.js has
    no i18n strings) — callers format `action`/`meta` into human-readable
    text at render time. */
function recordHistory(historyArr, action, meta, before, after) {
  if (!historyArr.length) {
    historyArr.push({ id: genHistId(), at: Date.now(), action: 'start', meta: null, snapshot: structuredClone(before) });
  }
  historyArr.push({ id: genHistId(), at: Date.now(), action, meta, snapshot: structuredClone(after) });
}

function defaultCmpSettings() {
  return {
    stRef:   { yearMode: 'match', fixedYear: null, threshold: 20 },
    locBase: { yearMode: 'match', fixedYear: null, threshold: 20 },
    locYear: { baseYear: null, threshold: 20 },
  };
}

function createTabState() {
  return {
    raw: [],
    briefDrafts: {},
    locationSummaries: {},
    sourceName: "",
    cols: [],
    colMap: null,
    rows: [],
    bdlSkipped: [], // below-detection readings left out by the 'exclude' method (still sampled)
    analyzed: false,
    standards: [],
    standardsHistory: [],
    refMap: null,
    baselineMap: null,
    depthSummaryMethod: 'avg',
    cmpSettings: defaultCmpSettings(),
    customCmp: [],
    customCmpHistory: [],
    bdlMethod: 'exclude',
    statsMethod: 'none',
    expectedReplicates: 1,
    reportHidden: { overall: false, minmax: false, selfTrend: false, refTrend: false, baseTrend: false },
    reportHiddenItems: { station: [], location: [] },
  };
}

const _state = {};
const TABS = ['sea', 'sed'];
TABS.forEach(t => { _state[t] = createTabState(); });

export function getState(t) {
  if (!_state[t]) _state[t] = createTabState();
  return _state[t];
}

/** New raw data replaces everything derived from the previous file — a
    different file may have different columns/parameters, so colMap and
    analysis results can't carry over; standards stay (they describe the
    tab/module, not any one upload) */
export function setRaw(t, raw, sourceName = '') {
  const s = getState(t);
  s.raw = raw;
  s.briefDrafts = {};
  s.locationSummaries = {};
  s.sourceName = sourceName;
  /* every column that appears in any row (a blank cell in row 1 leaves its key out) */
  s.cols = [...new Set(raw.flatMap(r => Object.keys(r)))];
  s.colMap = null;
  s.rows = [];
  s.bdlSkipped = [];
  s.analyzed = false;
  s.refMap = null;
  s.baselineMap = null;
  s.cmpSettings = defaultCmpSettings();
  s.customCmp = [];
  s.customCmpHistory = [];
}

export function setColMap(t, colMap) {
  getState(t).colMap = colMap;
}

export function getColMap(t) {
  return getState(t).colMap;
}

/** Raw-file column mapped to a logical field (year/loc/st/...), or null */
export function getColVal(t, key) {
  return getState(t).colMap?.fields?.[key] || null;
}

/** Raw-file columns whose mapped role is "Parameter" */
export function getParamCols(t) {
  const cm = getState(t).colMap;
  if (!cm?.params) return [];
  return Object.keys(cm.params);
}

/** Canonical parameter name for a raw column, per the confirmed mapping */
export function resolveCanonical(t, col) {
  return getState(t).colMap?.params?.[col] || col;
}

/** Every distinct parameter name known from the current upload, regardless
    of layout — wide format has one static column per parameter (today's
    getParamCols/resolveCanonical); long format's parameters are the
    distinct values found in the mapped Parameter-name column, since one
    column serves every parameter. Used anywhere a parameter-name list is
    needed before/without a full runCore() pass (Standards suggestions,
    Comparison's parameter picker, Report's own parameter list). */
export function getKnownParams(t) {
  const s = getState(t);
  const cm = s.colMap;
  if (cm?.layout === 'long') {
    const col = cm.fields?.paramName;
    if (!col) return [];
    return [...new Set(s.raw.map(r => String(r[col] ?? '').trim()).filter(Boolean))].sort();
  }
  return [...new Set(getParamCols(t).map(c => resolveCanonical(t, c)))].sort();
}

export function setRows(t, rows, bdlSkipped = []) {
  const s = getState(t);
  s.rows = rows;
  s.bdlSkipped = bdlSkipped;
  s.analyzed = true;
}

export function isAnalyzed(t) {
  return !!getState(t).analyzed;
}

// ── Standards library ─────────────────────────────────────────────────────

export function getStandards(t) {
  return getState(t).standards;
}

/** Every standard entry for a parameter (0, 1, or many — multi-tier),
    sorted least → most severe via sortStdEntriesBySeverity. */
export function getStandardsFor(t, parameter) {
  return sortStdEntriesBySeverity(getState(t).standards.filter(s => s.parameter === parameter));
}

export function addStandard(t, entry) {
  const s = getState(t);
  const before = structuredClone(s.standards);
  const id = 'std_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  s.standards.push({ id, decimals: null, tier: '', ...entry });
  recordHistory(s.standardsHistory, 'add', { parameter: entry.parameter, tier: entry.tier || null }, before, s.standards);
  return id;
}

export function updateStandard(t, id, patch) {
  const s = getState(t);
  const i = s.standards.findIndex(x => x.id === id);
  if (i === -1) return;
  const before = structuredClone(s.standards);
  s.standards[i] = { ...s.standards[i], ...patch };
  recordHistory(s.standardsHistory, 'update', { parameter: s.standards[i].parameter, tier: s.standards[i].tier || null }, before, s.standards);
}

export function removeStandard(t, id) {
  const s = getState(t);
  const removed = s.standards.find(x => x.id === id);
  if (!removed) return;
  const before = structuredClone(s.standards);
  s.standards = s.standards.filter(x => x.id !== id);
  recordHistory(s.standardsHistory, 'remove', { parameter: removed.parameter, tier: removed.tier || null }, before, s.standards);
}

/** Add several standards as one step (one history entry, one undo) —
    used by ready-made guideline sets. `label` names the set in History. */
export function addStandardsBulk(t, entries, label) {
  if (!entries.length) return 0;
  const s = getState(t);
  const before = structuredClone(s.standards);
  entries.forEach(entry => {
    const id = 'std_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    s.standards.push({ id, decimals: null, tier: '', ...entry });
  });
  recordHistory(s.standardsHistory, 'preset', { parameter: label, count: entries.length }, before, s.standards);
  return entries.length;
}

export function setStandards(t, list) {
  getState(t).standards = list;
}

// ── Standards edit history (session-only, revertable) ─────────────────────

export function getStandardsHistory(t) {
  return getState(t).standardsHistory;
}

export function revertStandardsTo(t, entryId) {
  const s = getState(t);
  const entry = s.standardsHistory.find(e => e.id === entryId);
  if (!entry) return;
  s.standards = structuredClone(entry.snapshot);
  recordHistory(s.standardsHistory, 'revert', { toId: entryId }, null, s.standards);
}

// ── REF / Baseline mapping ────────────────────────────────────────────────

/** { [location]: string[] } — every configured Location maps to zero or
    more REF stations (cross-Location assignment allowed) */
export function setRefMap(t, map) {
  getState(t).refMap = map;
}
export function getRefMap(t) {
  return getState(t).refMap;
}
export function setBaselineMap(t, map) {
  getState(t).baselineMap = map;
}
export function getBaselineMap(t) {
  return getState(t).baselineMap;
}

// ── Depth-level summarization (Seawater only) ─────────────────────────────

export function setDepthSummaryMethod(t, method) {
  getState(t).depthSummaryMethod = method;
}
export function getDepthSummaryMethod(t) {
  return getState(t).depthSummaryMethod;
}

// ── Below-detection-limit (BDL) handling ──────────────────────────────────

export function setBdlMethod(t, method) {
  getState(t).bdlMethod = method;
}
export function getBdlMethod(t) {
  return getState(t).bdlMethod;
}

// ── Expected replicate count (Data Quality: flags excess duplicates) ─────

export function setExpectedReplicates(t, n) {
  getState(t).expectedReplicates = n;
}
export function getExpectedReplicates(t) {
  return getState(t).expectedReplicates;
}

// ── Statistical significance testing (Location-level comparisons) ────────

export function setStatsMethod(t, method) {
  getState(t).statsMethod = method;
}
export function getStatsMethod(t) {
  return getState(t).statsMethod;
}

// ── Report tab section visibility (session preference) ───────────────────

export function getReportHidden(t) {
  return getState(t).reportHidden;
}
export function setReportSectionHidden(t, key, hidden) {
  getState(t).reportHidden[key] = hidden;
}

/** Per-grain hidden Station/Location keys (independent namespaces — a
    Station name and a Location name never collide, and switching grain
    already shows a completely different card set). Session preference,
    same as reportHidden above. */
export function getReportHiddenItems(t, grain) {
  return getState(t).reportHiddenItems[grain];
}
export function setReportItemHidden(t, grain, key, hidden) {
  const arr = getState(t).reportHiddenItems[grain];
  const i = arr.indexOf(key);
  if (hidden && i === -1) arr.push(key);
  else if (!hidden && i !== -1) arr.splice(i, 1);
}

// ── Comparison format settings ────────────────────────────────────────────

export function getCmpSettings(t) {
  return getState(t).cmpSettings;
}
export function updateCmpSettings(t, formatKey, patch) {
  const s = getState(t);
  s.cmpSettings[formatKey] = { ...s.cmpSettings[formatKey], ...patch };
}
export function setCmpSettings(t, settings) {
  getState(t).cmpSettings = { ...defaultCmpSettings(), ...settings };
}

// ── Custom comparisons (items 4–10) ───────────────────────────────────────

const CUSTOM_CMP_MAX = 7; // + 3 defaults = 10 total per module, per spec

export function getCustomCmp(t) {
  return getState(t).customCmp;
}

export function addCustomCmp(t, entry) {
  const s = getState(t);
  if (s.customCmp.length >= CUSTOM_CMP_MAX) return null;
  const before = structuredClone(s.customCmp);
  const id = 'cc_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  s.customCmp.push({
    id, yearMode: 'match', fixedYear: null, baseYear: null, aggMethod: 'avg', threshold: 20,
    ...entry,
  });
  recordHistory(s.customCmpHistory, 'add', { name: entry.name }, before, s.customCmp);
  return id;
}

export function updateCustomCmp(t, id, patch) {
  const s = getState(t);
  const i = s.customCmp.findIndex(x => x.id === id);
  if (i === -1) return;
  const before = structuredClone(s.customCmp);
  s.customCmp[i] = { ...s.customCmp[i], ...patch };
  recordHistory(s.customCmpHistory, 'update', { name: s.customCmp[i].name }, before, s.customCmp);
}

export function removeCustomCmp(t, id) {
  const s = getState(t);
  const removed = s.customCmp.find(x => x.id === id);
  if (!removed) return;
  const before = structuredClone(s.customCmp);
  s.customCmp = s.customCmp.filter(x => x.id !== id);
  recordHistory(s.customCmpHistory, 'remove', { name: removed.name }, before, s.customCmp);
}

export function setCustomCmp(t, list) {
  getState(t).customCmp = list.slice(0, CUSTOM_CMP_MAX);
}

// ── Custom comparison edit history (session-only, revertable) ─────────────

export function getCustomCmpHistory(t) {
  return getState(t).customCmpHistory;
}

export function revertCustomCmpTo(t, entryId) {
  const s = getState(t);
  const entry = s.customCmpHistory.find(e => e.id === entryId);
  if (!entry) return;
  s.customCmp = structuredClone(entry.snapshot);
  recordHistory(s.customCmpHistory, 'revert', { toId: entryId }, null, s.customCmp);
}

export { TABS };
