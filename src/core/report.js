/**
 * report.js — Report tab data layer (pure, no DOM). Aggregates what Data
 * Overview and Comparison already compute into structured per-Station /
 * per-Location summaries: standards status, exceedances (with station
 * attribution at Location level), Min-Max ranges (Location level), and
 * multi-year trends against itself / Reference / Baseline. No new
 * statistics — everything is a filtered read of getStationLevelValues /
 * getLocationLevelValues / compareCustom (comparisons.js) and
 * getStandardsFor / calcStat.
 */

import { getState, getKnownParams, getStandardsFor, getCmpSettings, getDepthSummaryMethod, getRefMap, getBaselineMap } from './state.js';
import { getStationLevelValues, getLocationLevelValues, compareCustom } from './comparisons.js';
import { calcStat } from './analysis.js';

const GRAIN_ROWKEY = { station: 'st', location: 'loc' };

function allParams(t) {
  return getKnownParams(t);
}

function sortedYears(rows) {
  return [...new Set(rows.map(r => r.yr))].filter(y => y != null).sort((a, b) => a - b);
}

/** First-year → last-year % change; null if <2 points or a null/zero base */
function trendDirection(points, field) {
  if (points.length < 2) return null;
  const first = points[0][field], last = points[points.length - 1][field];
  if (first == null || last == null || !isFinite(first) || !isFinite(last) || first === 0) return null;
  const pct = (last - first) / Math.abs(first) * 100;
  return Math.abs(pct) < 5 ? { label: 'stable', pct } : { label: pct > 0 ? 'up' : 'down', pct };
}

/** Exceeding parameters within a set of rows (already filtered to one
    Station or Location). At Location level (attributeStation) this dedupes
    to one entry per (parameter, station) pair, showing that station's
    worst reading — so the reader knows exactly which station exceeded.
    "Worst" ranks by severity tier first (a Critical breach always outranks
    a Watch breach), then by distance from that tier's own threshold. */
function getExceeding(t, rows, attributeStation) {
  const byPk = {};
  rows.forEach(r => { (byPk[r.pk] ??= []).push(r); });
  const exceeding = [];
  let notSetCount = 0, passCount = 0;
  Object.entries(byPk).forEach(([pk, prows]) => {
    const stds = getStandardsFor(t, pk); // severity-sorted least → most severe
    if (!stds.length) { notSetCount++; return; }
    const rankOf = tier => stds.findIndex(s => (s.tier || null) === tier);
    const isWorse = (b, a) => {
      const rb = rankOf(b.sc_tier), ra = rankOf(a.sc_tier);
      if (rb !== ra) return rb > ra;
      return Math.abs(b.val - stds[rb].value) > Math.abs(a.val - stds[ra].value);
    };
    const badRows = prows.filter(r => r.sc_status === 'exceed');
    if (!badRows.length) { passCount++; return; }
    const pushEntry = (r, st) => {
      const rank = rankOf(r.sc_tier);
      const std = stds[rank];
      exceeding.push({
        pk, ...(st != null ? { st } : {}), value: r.val, unit: r.unit, yr: r.yr, std,
        tier: std.tier || null, isMostSevere: rank === stds.length - 1,
      });
    };
    if (attributeStation) {
      const byStation = {};
      badRows.forEach(r => {
        const cur = byStation[r.st];
        if (!cur || isWorse(r, cur)) byStation[r.st] = r;
      });
      Object.entries(byStation).forEach(([st, r]) => pushEntry(r, st));
    } else {
      const worst = badRows.reduce((a, b) => isWorse(b, a) ? b : a);
      pushEntry(worst);
    }
  });
  return { exceeding, notSetCount, passCount };
}

/** When a Location's assigned Baseline station(s) only ever have data for
    a single year (the common "one-time baseline survey done once before a
    project starts" pattern), pin the trend comparison to that year instead
    of same-year matching — 'match' mode would otherwise never find an
    overlapping year against the subject's own (typically later, multi-
    year) readings, and the "Trend vs Baseline" section would always come
    back empty. A Baseline that does span multiple years keeps using
    'match' (the more meaningful behavior when a real per-year baseline
    exists). */
function singleBaselineYear(t, baselineStations) {
  if (!baselineStations?.length) return null;
  const years = [...new Set(getState(t).rows.filter(r => baselineStations.includes(r.st)).map(r => r.yr))].filter(y => y != null);
  return years.length === 1 ? years[0] : null;
}

/** Multi-year REF/Baseline comparison for one parameter and one specific
    subject (Station or Location), via compareCustom — same engine Tab 2's
    Custom Comparison builder uses, just filtered to one group and every
    year (not only 'different' years) to show the trend. Same-year matching
    by default; pass `fixedYear` to pin every point at a single Baseline
    year instead (see singleBaselineYear). */
function refBaselineTrend(t, pk, subjectKind, refKind, groupKey, method, threshold, fixedYear) {
  const def = {
    subjectKind, refKind, aggMethod: method, threshold,
    yearMode: fixedYear != null ? 'fixed' : 'match', fixedYear: fixedYear ?? null,
  };
  return compareCustom(t, pk, def)
    .filter(r => r.group === groupKey && r.refVal != null)
    .sort((a, b) => a.yr - b.yr);
}

export function getReportGroups(t, grain) {
  const rows = getState(t).rows;
  const key = GRAIN_ROWKEY[grain];
  const keys = [...new Set(rows.map(r => r[key]))].filter(k => k != null).sort();
  return keys.map(k => grain === 'station'
    ? summarizeStation(t, k, rows.filter(r => r.st === k))
    : summarizeLocation(t, k, rows.filter(r => r.loc === k)));
}

function summarizeStation(t, key, rows) {
  const loc = rows[0]?.loc ?? null;
  const years = sortedYears(rows);
  const method = getDepthSummaryMethod(t);
  const params = [...new Set(rows.map(r => r.pk))].sort();
  const cmpSettings = getCmpSettings(t);
  const { exceeding, notSetCount, passCount } = getExceeding(t, rows, false);

  const selfTrend = params.map(pk => {
    const points = getStationLevelValues(t, pk, method).filter(v => v.st === key).sort((a, b) => a.yr - b.yr);
    return { pk, points, trend: trendDirection(points, 'val') };
  }).filter(x => x.points.length >= 2);

  const hasRef = !!(getRefMap(t)?.[loc]?.length);
  const refTrend = hasRef ? params.map(pk => {
    const points = refBaselineTrend(t, pk, 'station', 'reference', key, method, cmpSettings.stRef.threshold);
    return { pk, points, trend: trendDirection(points, 'pctDiff') };
  }).filter(x => x.points.length) : [];

  const baselineStations = getBaselineMap(t)?.[loc];
  const hasBaseline = !!baselineStations?.length;
  const baselineFixedYear = hasBaseline ? singleBaselineYear(t, baselineStations) : null;
  const baselineTrend = hasBaseline ? params.map(pk => {
    const points = refBaselineTrend(t, pk, 'station', 'baseline', key, method, cmpSettings.stRef.threshold, baselineFixedYear);
    return { pk, points, trend: trendDirection(points, 'pctDiff') };
  }).filter(x => x.points.length) : [];

  return {
    grain: 'station', key, loc, n: rows.length, paramCount: params.length, years,
    exceeding, notSetCount, passCount, selfTrend, hasRef, refTrend, hasBaseline, baselineTrend,
  };
}

function summarizeLocation(t, key, rows) {
  const years = sortedYears(rows);
  const method = getDepthSummaryMethod(t);
  const params = [...new Set(rows.map(r => r.pk))].sort();
  const cmpSettings = getCmpSettings(t);
  const stationCount = new Set(rows.map(r => r.st)).size;
  const { exceeding, notSetCount, passCount } = getExceeding(t, rows, true);

  const minMax = params.map(pk => {
    const prows = rows.filter(r => r.pk === pk);
    const st = calcStat(prows.map(r => r.val));
    return { pk, min: st.min, max: st.max, unit: prows[0]?.unit };
  });

  const selfTrend = params.map(pk => {
    const points = getLocationLevelValues(t, pk, method).filter(v => v.loc === key).sort((a, b) => a.yr - b.yr);
    return { pk, points, trend: trendDirection(points, 'val') };
  }).filter(x => x.points.length >= 2);

  const baselineStations = getBaselineMap(t)?.[key];
  const hasBaseline = !!baselineStations?.length;
  const baselineFixedYear = hasBaseline ? singleBaselineYear(t, baselineStations) : null;
  const baselineTrend = hasBaseline ? params.map(pk => {
    const points = refBaselineTrend(t, pk, 'location', 'baseline', key, method, cmpSettings.locBase.threshold, baselineFixedYear);
    return { pk, points, trend: trendDirection(points, 'pctDiff') };
  }).filter(x => x.points.length) : [];

  return {
    grain: 'location', key, n: rows.length, paramCount: params.length, years, stationCount,
    exceeding, notSetCount, passCount, minMax, selfTrend, hasBaseline, baselineTrend,
  };
}

const natural = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });

/** Data Overview "Location summary" (Sediment): for each Location — its
    years, stations, parameters, the standards set for those parameters
    (by source and tier), and every parameter that exceeded one, with the
    stations and years where it did. Reads the same sc_status / sc_tier the
    dashboard table colours by, so the two never disagree. */
const stdKey = s => (s.source || '') + '\u0001' + (s.tier || '');

/* "suspicious value" hints on exceeding readings — a nudge to check units or
   the lab sheet, never a correction. Only high readings are judged. */
const SUSP_RATIO = 10;      // ≥ 10× the strictest limit, or ≥ 10× the parameter's median
const SUSP_MIN_N = 5;       // a median needs at least this many readings to mean anything
function medianByParam(rows) {
  const by = new Map();
  rows.forEach(r => { if (!r.is_bdl && Number.isFinite(r.val)) (by.get(r.pk) || by.set(r.pk, []).get(r.pk)).push(r.val); });
  const out = new Map();
  by.forEach((vals, pk) => {
    if (vals.length < SUSP_MIN_N) return;
    const v = vals.sort((a, b) => a - b), m = v.length >> 1;
    out.set(pk, v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2);
  });
  return out;
}
/** Why a station's worst reading looks off: way over the strictest limit,
    way over what the rest of the data shows (unit mix-up / decimal slip), or
    the same round number at several stations in the same year (often a
    detection limit typed in as a result). */
function suspicion(s, pk, all, med, lr) {
  const out = [];
  if (!Number.isFinite(s.val) || s.val <= 0) return out;
  const top = [...all].reverse().find(x => x.direction !== 'min' && Number(x.value) > 0);
  if (top && s.val >= SUSP_RATIO * Number(top.value)) out.push({ kind: 'std', x: s.val / Number(top.value), std: top });
  const m = med.get(pk);
  if (m > 0 && s.val >= SUSP_RATIO * m) out.push({ kind: 'median', x: s.val / m, med: m });
  if (Number.isInteger(Math.round(s.val * 1e6) / 1e5)) { // a round number (≤ 1 decimal)
    const same = new Set(lr.filter(r => r.pk === pk && !r.is_bdl && r.yr === s.valYr && r.val === s.val).map(r => r.st));
    if (same.size >= 2) out.push({ kind: 'same', n: same.size, yr: s.valYr });
  }
  return out;
}

export function getLocationOverview(t, rows = getState(t).rows, bdlRows = getState(t).bdlSkipped || []) {
  const med = medianByParam(getState(t).rows); // whole dataset, so a filter does not move it
  const locs = [...new Set([...rows, ...bdlRows].map(r => r.loc))].filter(k => k != null).sort(natural);
  return locs.map(loc => {
    const lr = rows.filter(r => r.loc === loc);
    /* below-detection readings left out of the calculations still mean the
       station was sampled (and did not exceed) */
    const lb = bdlRows.filter(r => r.loc === loc);
    const params = [...new Set([...lr, ...lb].map(r => r.pk))].sort(natural);
    const stations = [...new Set([...lr, ...lb].map(r => r.st))].filter(s => s != null).sort(natural);
    const years = sortedYears([...lr, ...lb]);
    const allSt = stations;

    /* standards that apply here: one entry per source + tier, with the parameters it covers */
    const stdMap = new Map();
    let withStd = 0;
    params.forEach(pk => {
      const stds = getStandardsFor(t, pk);
      if (stds.length) withStd++;
      stds.forEach(s => {
        const k = (s.source || '') + '\u0001' + (s.tier || '');
        if (!stdMap.has(k)) stdMap.set(k, { source: s.source || '', tier: s.tier || '', params: [] });
        stdMap.get(k).params.push(pk);
      });
    });

    /* exceedances per parameter → station → years and worst reading */
    const exMap = new Map();
    lr.filter(r => r.sc_status === 'exceed').forEach(r => {
      const stds = getStandardsFor(t, r.pk);
      const std = stds.find(s => (s.tier || null) === (r.sc_tier ?? null)) || stds[stds.length - 1];
      if (!exMap.has(r.pk)) exMap.set(r.pk, { pk: r.pk, unit: r.unit, stations: new Map() });
      const e = exMap.get(r.pk);
      const cur = e.stations.get(r.st) || { st: r.st, years: new Set(), val: null, dir: std?.direction || 'max', rank: -1, tier: '', std: null };
      cur.years.add(r.yr);
      /* a station counts once, under the highest standard it went over in any
         year — going over ERM does not also count it under ERL / SQG */
      const rank = std ? stds.indexOf(std) : -1;
      if (rank > cur.rank) { cur.rank = rank; cur.tier = std.tier || ''; cur.severe = rank === stds.length - 1; cur.std = std; }
      if (cur.val == null || (cur.dir === 'min' ? r.val < cur.val : r.val > cur.val)) { cur.val = r.val; cur.valYr = r.yr; }
      e.stations.set(r.st, cur);
    });
    const exceeding = [...exMap.values()].sort((a, b) => natural(a.pk, b.pk)).map(e => {
      const all = getStandardsFor(t, e.pk); // least → most severe
      const stations = [...e.stations.values()].sort((a, b) => natural(a.st, b.st))
        .map(s => ({
          st: s.st, val: s.val, tier: s.tier, severe: s.severe !== false,
          years: [...s.years].filter(y => y != null).sort((a, b) => a - b),
          over: s.std ? all.filter(x => stdKey(x) === stdKey(s.std)) : [], // the highest standard it went over
          valYr: s.valYr ?? null,
          susp: suspicion(s, e.pk, all, med, lr),
        }));
      const used = all.filter(x => stations.some(st => st.over.includes(x)));
      /* stations that sampled it: a number, or a below-detection result */
      const pr = lr.filter(r => r.pk === e.pk && r.st != null);
      const pb = lb.filter(r => r.pk === e.pk && r.st != null);
      const numSt = new Set(pr.filter(r => !r.is_bdl).map(r => r.st));
      const measured = new Set([...pr, ...pb].map(r => r.st));
      /* stations whose every reading was below detection, with what the lab
         reported ("<0.01", "ND" …) — they count as sampled, not exceeding */
      const bdlMap = new Map();
      [...pb, ...pr.filter(r => r.is_bdl)].forEach(r => {
        if (numSt.has(r.st) || e.stations.has(r.st)) return;
        const txt = r.raw ?? r.bdl_raw ?? (r.bdl_limit != null ? '<' + r.bdl_limit : 'ND');
        if (!bdlMap.has(r.st)) bdlMap.set(r.st, { st: r.st, vals: new Set(), years: new Set() });
        const b = bdlMap.get(r.st);
        b.vals.add(txt);
        if (r.yr != null) b.years.add(r.yr);
      });
      const bdl = [...bdlMap.values()].sort((a, b) => natural(a.st, b.st))
        .map(b => ({ st: b.st, vals: [...b.vals], years: [...b.years].sort((x, y) => x - y) }));
      return {
        pk: e.pk, unit: e.unit,
        measured: measured.size,
        bdl,
        missing: allSt.filter(st => !measured.has(st)), // no reading of it at all
        stds: used,
        /* stations per standard, each station under its highest one only (they add up to stations.length) */
        byStd: used.map(s => ({ std: s, n: stations.filter(x => x.over.includes(s)).length })),
        stations,
      };
    });

    return { loc, years, stations, params, withStd, standards: [...stdMap.values()], exceeding };
  });
}
