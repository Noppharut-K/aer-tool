/**
 * locReport.js — report sentences for one Location of the Location summary:
 *  - compare it with reference / baseline stations the user picks from the data
 *    (by the Location's mean, or station by station naming only the stations
 *    that differ by more than the chosen %), and
 *  - year-over-year change across a span of years the user picks.
 * Pure calculation + wording. The wording is deliberately neutral: values,
 * higher / lower / similar and by how much — no judgement words.
 */

import { fmtVal } from './analysis.js';

const natural = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
const mean = a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : null;

/** one mean per station × year × parameter, so replicates do not weigh a station more */
export function stationMeans(rows) {
  const acc = new Map();
  rows.forEach(r => {
    if (r.st == null || !Number.isFinite(r.val)) return;
    const k = r.st + '\u0001' + r.yr + '\u0001' + r.pk;
    (acc.get(k) || acc.set(k, { st: r.st, loc: r.loc, yr: r.yr, pk: r.pk, unit: r.unit, vals: [] }).get(k)).vals.push(r.val);
  });
  return [...acc.values()].map(x => ({ ...x, val: mean(x.vals) }));
}

/** sorted years with data at this Location */
export function locYears(sm, loc) {
  return [...new Set(sm.filter(x => x.loc === loc && x.yr != null).map(x => x.yr))].sort((a, b) => a - b);
}

/** every station in the data, grouped by Location, for the reference picker */
export function stationsByLoc(sm) {
  const by = new Map();
  sm.forEach(x => { if (!by.has(x.loc)) by.set(x.loc, new Set()); by.get(x.loc).add(x.st); });
  return [...by].sort((a, b) => natural(a[0], b[0])).map(([loc, s]) => ({ loc, stations: [...s].sort(natural) }));
}

/** a vs b: similar when within ±pct %, else higher / lower with the % and ratio */
export function relate(a, b, pct) {
  if (a == null || b == null) return null;
  if (b === 0) return a === 0 ? { kind: 'eq', p: 0, ratio: 1 } : { kind: 'hi', p: Infinity, ratio: Infinity };
  const p = (a - b) / Math.abs(b) * 100;
  return { kind: Math.abs(p) <= pct ? 'eq' : p > 0 ? 'hi' : 'lo', p, ratio: a / b };
}

/**
 * Location vs reference stations.
 * cfg: { refs: [st], yr, refYr: 'same' | 'all' | year, pks: [pk], basis: 'mean' | 'station', pct }
 */
export function compareRef(sm, loc, cfg) {
  const refs = new Set(cfg.refs);
  const yrOf = cfg.refYr === 'same' ? cfg.yr : cfg.refYr;
  const used = new Map(); // reference station → years actually used, for the wording
  const out = cfg.pks.map(pk => {
    const here = sm.filter(x => x.loc === loc && x.pk === pk && x.yr === cfg.yr && !refs.has(x.st));
    /* reference: each station's value for the chosen year, or its mean over all years */
    const refVals = [...refs].map(st => {
      const mine = sm.filter(x => x.st === st && x.pk === pk);
      let v = yrOf === 'all' ? mine : mine.filter(x => x.yr === yrOf);
      /* "same year" but the station was not sampled that year (a one-off
         baseline survey, say): use what it has — the text names the years */
      if (!v.length && cfg.refYr === 'same') v = mine;
      v.forEach(x => { if (x.yr != null) (used.get(st) || used.set(st, new Set()).get(st)).add(x.yr); });
      return v.length ? mean(v.map(x => x.val)) : null;
    }).filter(v => v != null);
    const unit = (here[0] || sm.find(x => x.pk === pk) || {}).unit || '';
    const a = mean(here.map(x => x.val)), b = mean(refVals);
    const stations = here.slice().sort((x, y) => natural(x.st, y.st))
      .map(x => ({ st: x.st, val: x.val, rel: relate(x.val, b, cfg.pct) }));
    return { pk, unit, a, nA: here.length, b, nB: refVals.length, rel: relate(a, b, cfg.pct), stations };
  });
  return { rows: out, refYears: new Map([...used].map(([st, y]) => [st, [...y].sort((a, b) => a - b)])) };
}

/**
 * Change across a span of years: the Location mean of each year, first vs last.
 * cfg: { years: [y…], pks, pct }
 */
export function compareYears(sm, loc, cfg) {
  return cfg.pks.map(pk => {
    const by = {};
    let unit = '';
    cfg.years.forEach(y => {
      const v = sm.filter(x => x.loc === loc && x.pk === pk && x.yr === y);
      if (v.length) unit = unit || v[0].unit || '';
      by[y] = v.length ? mean(v.map(x => x.val)) : null;
    });
    const have = cfg.years.filter(y => by[y] != null);
    const first = have[0], last = have[have.length - 1];
    return { pk, unit, by, first, last, rel: have.length >= 2 ? relate(by[last], by[first], cfg.pct) : null };
  });
}

/* ── wording ─────────────────────────────────────────────── */

const u = (v, unit) => fmtVal(v) + (unit ? ' ' + unit : '');
const MEDIUM = { sed: { th: 'ตะกอนดิน', en: 'sediment' }, sea: { th: 'น้ำทะเล', en: 'seawater' } };
const list = (a, isEN) => a.length <= 1 ? a.join('') : a.slice(0, -1).join(', ') + (isEN ? ' and ' : ' และ ') + a[a.length - 1];

/** how many stations, worded for the sentence it sits in (TH word order differs per verb) */
/* the unit being counted: stations (default) or, in a Field, whole Locations */
const ST = { th: 'สถานี', sp: '', pre: 'สถานี ', en1: 'station', en: 'stations' };
const unitOf = name => ({ th: name, sp: ' ', pre: ' ', en1: name, en: name + 's' }); // 'Location' in a Field, 'Field' in a Project
function who(n, m, isEN, U = ST) {
  if (isEN) return n === m ? `every ${U.en1} (${m})` : n > m / 2 ? `most ${U.en} (${n} of ${m})` : `${n} of ${m} ${U.en}`;
  return n === m ? 'all' : n > m / 2 ? 'most' : 'some';
}
const whoTh = (n, m, kind, U = ST) => kind === 'all' ? `ทุก${U.sp}${U.th} (${m} ${U.th})` : kind === 'most' ? `${U.th}${U.sp}ส่วนใหญ่ (${n} จาก ${m} ${U.th})` : `${n} จาก ${m} ${U.th}`;
/** which way the off stations go: 'สูงกว่า' / 'ต่ำกว่า' / 'ต่างจาก' (+ "(สูงกว่า 5 สถานี และต่ำกว่า 1 สถานี)" when mixed).
    The paragraph gives no % — the table has those. */
function direction(off, isEN, U = ST) {
  const hi = off.filter(s => s.rel.kind === 'hi').length, lo = off.length - hi;
  if (!lo) return { verb: isEN ? 'higher than' : 'สูงกว่า', mix: '' };
  if (!hi) return { verb: isEN ? 'lower than' : 'ต่ำกว่า', mix: '' };
  return { verb: isEN ? 'different from' : 'ต่างจาก', mix: isEN ? `, higher at ${hi} and lower at ${lo}` : ` โดยสูงกว่า ${hi} ${U.th} และต่ำกว่า ${lo} ${U.th}` };
}
/** the other stations: named only while they are the smaller group and no more
    than `thr` % of all stations; past that they are summed up as a group */
function restTxt(rest, nOther, isEN, what, thr = 10, U = ST) {
  if (!rest.length) return '';
  const many = rest.length / (rest.length + nOther) * 100 > thr;
  if (rest.length <= nOther && !many) return isEN ? `, while ${list(rest, isEN)} ${rest.length > 1 ? 'are' : 'is'} ${what}` : ` ในขณะที่${U.pre}${list(rest, isEN)} ${what}`;
  const m = rest.length + nOther;
  if (rest.length > m / 2) return isEN ? `; most ${U.en} (${rest.length} of ${m}) are ${what}` : ` ส่วน${U.sp}${U.th}${U.sp}ส่วนใหญ่ (${rest.length} จาก ${m} ${U.th}) ${what}`;
  return isEN ? `; the other ${rest.length} are ${what}` : ` ส่วนอีก ${rest.length} ${U.th}${U.sp}${what}`;
}

/* the words for failing a standard, by its direction: a maximum is gone over ("เกินเกณฑ์"),
   a minimum such as DO is fallen under ("ต่ำกว่าเกณฑ์"), a range such as pH is left ("ไม่อยู่ในเกณฑ์").
   it.dir: 'max' (default) | 'min' | 'both' */
const VERB = {
  max: { th: 'เกินเกณฑ์', thS: 'เกิน', thOk: 'ไม่เกินเกณฑ์', en: 'exceeds', enS: 'over' },
  min: { th: 'ต่ำกว่าเกณฑ์', thS: 'ต่ำกว่า', thOk: 'ไม่ต่ำกว่าเกณฑ์', en: 'is below the standard', enS: 'under' },
  both: { th: 'ไม่อยู่ในเกณฑ์', thS: 'นอกเกณฑ์', thOk: 'อยู่ในเกณฑ์', en: 'is outside the standard', enS: 'outside' },
};
const vb = it => VERB[it?.dir] || VERB.max;
/** "within" for a list of parameters: "ไม่เกินเกณฑ์" when all are maximums, else the neutral "อยู่ในเกณฑ์" */
const okAll = (its, isEN) => isEN ? 'within the standard' : its.every(it => vb(it) === VERB.max) ? 'ไม่เกินเกณฑ์' : 'อยู่ในเกณฑ์';

/**
 * Exceedances in one year, same rule as the station comparison: a few
 * stations are named; past `thr` % they are counted (by standard) and the
 * stations within the standard are named when they are the smaller group.
 * items: [{ pk, unit, m, ex: [{ st, val, tier }], byStd: [{ name, n }], ok: [st] }]
 */
export function exceedParagraph(yr, items, thr, isEN) {
  if (!items.length) return '';
  const head = isEN ? `Against the standards in ${yr}: ` : `เมื่อเทียบกับเกณฑ์มาตรฐาน ปี ${yr} พบว่า `;
  const parts = [], clean = [], cleanIt = [];
  items.forEach(it => {
    const V = vb(it);
    if (!it.ex.length) { clean.push(it.pk); cleanIt.push(it); return; }
    const tiers = it.byStd.map(b => `${b.name} ${b.n}`).join(', ');
    if (it.ex.length / it.m * 100 <= thr) {
      parts.push(isEN
        ? `${it.pk} ${V.en} at ${list(it.ex.map(s => `${s.st} (${u(s.val, it.unit)}, ${V.enS} ${s.tier})`), isEN)}`
        : `${it.pk} ${V.th}ที่สถานี ${list(it.ex.map(s => `${s.st} (${u(s.val, it.unit)}, ${V.thS} ${s.tier})`), isEN)}`);
      return;
    }
    parts.push(isEN
      ? `${it.pk} ${V.en} at ${who(it.ex.length, it.m, isEN)} (${tiers})${restTxt(it.ok, it.ex.length, isEN, 'within the standard', thr)}`
      : (() => { const k = who(it.ex.length, it.m, false), w = whoTh(it.ex.length, it.m, k);
          return `${it.pk} ${V.th}${k === 'most' ? 'ใน' : k === 'all' ? '' : ' '}${w} (${tiers})${restTxt(it.ok, it.ex.length, isEN, V.thOk, thr)}`; })());
  });
  if (clean.length) parts.push(isEN ? `${list(clean, isEN)} ${clean.length > 1 ? 'are' : 'is'} within the standard at every station` : `${parts.length ? 'ส่วน ' : ''}${list(clean, isEN)} ${okAll(cleanIt, isEN)}ทุกสถานี`);
  return head + parts.join(isEN ? '; ' : ' ') + (isEN ? '.' : '');
}

/** exceedances counted per group of a column: [{ pk, per: [{ label, n, m }] }] (groups with no reading left out) */
export function exceedByGroup(groups, items) {
  return items.map(it => {
    const ex = new Set(it.ex.map(x => String(x.st))), have = new Set([...it.ex.map(x => String(x.st)), ...it.ok.map(String)]);
    const per = groups.map(g => {
      const sts = [...g.stations].map(String).filter(st => have.has(st));
      return { label: g.label, n: sts.filter(st => ex.has(st)).length, m: sts.length, ex: it.ex.filter(x => g.stations.has(x.st) || g.stations.has(String(x.st))) };
    }).filter(p => p.m);
    return { pk: it.pk, unit: it.unit, dir: it.dir, per };
  });
}

/**
 * Exceedances split by the groups of a column (Distance bands, Direction …):
 * "Arsenic เกินเกณฑ์ในกลุ่ม 150–600 ทุกสถานี (3 สถานี) และกลุ่ม 800–1600 1 จาก 4 สถานี
 *  ส่วนกลุ่ม 2000–2500 ไม่เกินเกณฑ์". Counts only — station names are on the card.
 * Works for any column: numeric bands or text values alike.
 */
export function columnExceedParagraph(yr, col, byGroup, thr, isEN, plain = false, names = 'station') {
  const items = byGroup.filter(it => it.per.length);
  if (!items.length) return '';
  const head = isEN ? `Against the standards in ${yr}, by ${col}: ` : `เมื่อเทียบกับเกณฑ์มาตรฐาน ปี ${yr} แยกตาม ${col} พบว่า `;
  /* plain: the groups are named things (Locations, Fields), not bands of a column */
  const g = l => plain ? String(l) : isEN ? `group ${l}` : `กลุ่ม ${l}`;
  const grp = plain ? col : (isEN ? 'group' : 'กลุ่ม'); // "every Location" / "ทุกกลุ่ม"
  const sp = plain && !isEN ? ' ' : ''; // Thai: "ใน Loc-A", but "ในกลุ่ม A"
  /* same words as the Baseline paragraph: every / most / n of m */
  const cnt = p => p.n === p.m ? (isEN ? `every station (${p.m})` : `ทุกสถานี (${p.m} สถานี)`)
    : p.n > p.m / 2 ? (isEN ? `most stations (${p.n} of ${p.m})` : `สถานีส่วนใหญ่ (${p.n} จาก ${p.m} สถานี)`)
    : (isEN ? `${p.n} of ${p.m} stations` : `${p.n} จาก ${p.m} สถานี`);
  const parts = [], clean = [], cleanIt = [];
  items.forEach(it => {
    const V = vb(it);
    const hit = it.per.filter(p => p.n), none = it.per.filter(p => !p.n);
    if (!hit.length) { clean.push(it.pk); cleanIt.push(it); return; }
    /* same rule as Baseline, over the whole Location: up to thr % of its stations → name them (with their group) */
    const nAll = hit.reduce((a, p) => a + p.n, 0), mAll = it.per.reduce((a, p) => a + p.m, 0);
    /* names = 'station' (Location card), 'group' (a Field: name the Locations with their counts)
       or 'none' (a Project: counts per Field only) */
    if (names === 'group' && nAll / mAll * 100 <= thr) {
      const named = hit.map(p => `${g(p.label)} (${isEN ? `${p.n} of ${p.m} stations` : `${p.n} จาก ${p.m} สถานี`})`);
      parts.push(isEN ? `${it.pk} ${V.en} at ${list(named, isEN)}` : `${it.pk} ${V.th}ที่ ${list(named, isEN)}`);
      return;
    }
    if (names === 'station' && nAll / mAll * 100 <= thr) {
      const named = hit.flatMap(p => p.ex.map(x => isEN ? `${x.st} (${g(p.label)}, ${u(x.val, it.unit)}, ${V.enS} ${x.tier})` : `${x.st} (${g(p.label)}, ${u(x.val, it.unit)}, ${V.thS} ${x.tier})`));
      parts.push(isEN ? `${it.pk} ${V.en} at ${list(named, isEN)}` : `${it.pk} ${V.th}ที่สถานี ${list(named, isEN)}`);
      return;
    }
    if (it.per.length > 1 && hit.length === it.per.length && hit.every(p => p.n === p.m)) {
      parts.push(isEN ? `${it.pk} ${V.en} at every station in every ${grp}` : `${it.pk} ${V.th}ทุกสถานีในทุก${sp}${grp}`);
      return;
    }
    const lead = it.per.length === 1 ? (isEN ? ' in' : 'ใน' + sp) : hit.length === it.per.length ? (isEN ? ` in every ${grp}:` : `ทุก${sp}${grp} โดย${sp}`) : hit.length === 1 ? (isEN ? ' only in' : 'เฉพาะ' + sp) : (isEN ? ' in' : 'ใน' + sp);
    const what = list(hit.map(p => `${g(p.label)} ${cnt(p)}`), isEN);
    const rest = none.length ? (isEN ? `; ${list(none.map(p => p.label), isEN)} within the standard` : ` ส่วน${plain ? ' ' : ''}${g(list(none.map(p => p.label), isEN))} ${V.thOk}`) : '';
    parts.push(isEN ? `${it.pk} ${V.en}${lead} ${what}${rest}` : `${it.pk} ${V.th}${lead}${what}${rest}`);
  });
  if (clean.length) parts.push(isEN ? `${list(clean, isEN)}: within the standard in every ${grp}` : `${parts.length ? 'ส่วน ' : ''}${list(clean, isEN)} ${okAll(cleanIt, isEN)}ในทุก${sp}${grp}`);
  return head + parts.join(isEN ? '; ' : ' ') + (isEN ? '.' : '');
}

/** Exceedances across a span of years: "Mercury เกินเกณฑ์ 3, 4 และ 5 สถานี ในปี 2021, 2022 และ 2023 ตามลำดับ (จาก 10 สถานี)"
    items: [{ pk, per: [{ yr, n, m }] }] */
export function exceedYearsParagraph(years, items, isEN) {
  if (!items.length) return '';
  const allMax = items.every(it => vb(it) === VERB.max);
  const head = isEN ? (allMax ? 'Stations over a standard: ' : 'Stations not meeting a standard: ') : (allMax ? 'จำนวนสถานีที่เกินเกณฑ์มาตรฐาน: ' : 'จำนวนสถานีที่ไม่เป็นไปตามเกณฑ์มาตรฐาน: ');
  const parts = [], clean = [], cleanIt = [];
  items.forEach(it => {
    const V = vb(it);
    const per = it.per.filter(p => p.m > 0);
    if (!per.some(p => p.n)) { clean.push(it.pk); cleanIt.push(it); return; }
    const sameM = per.every(p => p.m === per[0].m);
    if (sameM && per.length > 1 && per.every(p => p.n === per[0].n)) {
      parts.push(isEN ? `${it.pk} ${per[0].n} of ${per[0].m} every year` : `${it.pk} ${V.th} ${per[0].n} จาก ${per[0].m} สถานี ทุกปี`);
      return;
    }
    const ns = per.map(p => sameM ? String(p.n) : (isEN ? `${p.n} of ${p.m}` : `${p.n} จาก ${p.m}`));
    parts.push(isEN
      ? `${it.pk} ${list(ns, isEN)} in ${list(per.map(p => String(p.yr)), isEN)}${per.length > 1 ? ' respectively' : ''}${sameM ? ` (of ${per[0].m})` : ''}`
      : `${it.pk} ${V.th} ${list(ns, isEN)} สถานี ในปี ${list(per.map(p => String(p.yr)), isEN)}${per.length > 1 ? ' ตามลำดับ' : ''}${sameM ? ` (จาก ${per[0].m} สถานี)` : ''}`);
  });
  if (clean.length) parts.push(isEN ? `${list(clean, isEN)}: none in ${years[0]}–${years[years.length - 1]}` : `${parts.length ? 'ส่วน ' : ''}${list(clean, isEN)} ${okAll(cleanIt, isEN)}ทุกปี`);
  return head + parts.join(isEN ? '; ' : ' ') + (isEN ? '.' : '');
}

export function refParagraph(t, loc, cfg, res, isEN) {
  const med = MEDIUM[t] || MEDIUM.sed;
  const rows = res.rows.filter(r => r.a != null && r.b != null);
  /* "BL-01 (ปี 2019), Offshore ทุกสถานี (3 สถานี, ปี 2023)" — each pick with the years it gave */
  const yrsTxt = ys => !ys.length ? '' : ys.length === 1 ? (isEN ? '' : 'ปี ') + ys[0] : (isEN ? 'mean of ' : 'เฉลี่ยปี ') + ys.join(', ');
  const groups = cfg.refGroups || cfg.refs.map(st => ({ st, stations: [st] }));
  const refsTxt = groups.map(g => {
    const ys = [...new Set(g.stations.flatMap(st => res.refYears.get(st) || []))].sort((a, b) => a - b);
    if (g.st) return g.st + (ys.length ? ` (${yrsTxt(ys)})` : '');
    const inner = [isEN ? `${g.stations.length} stations` : `${g.stations.length} สถานี`, yrsTxt(ys)].filter(Boolean).join(', ');
    return (isEN ? `all of ${g.loc}` : `${g.loc} ทุกสถานี`) + ` (${inner})`;
  }).join(', ');
  /* per Location / Field: the units are counted in nA, the real stations come in cfg.nSt */
  const nU = Math.max(0, ...res.rows.map(r => r.nA)), byUnit = cfg.basis === 'loc' && cfg.nSt != null;
  const nSt = byUnit ? cfg.nSt : nU;
  const cnt = isEN ? `${nSt} stations${byUnit ? `, ${nU} ${cfg.unit || 'Location'}s` : ''}` : `${nSt} สถานี${byUnit ? `, ${nU} ${cfg.unit || 'Location'}` : ''}`;
  const head = isEN
    ? `${med.en[0].toUpperCase() + med.en.slice(1)} at ${loc} in ${cfg.yr} (${cnt}) compared with the reference ${refsTxt}: `
    : `ผลการตรวจวัดคุณภาพ${med.th}บริเวณ ${loc} ปี ${cfg.yr} (${cnt}) เมื่อเทียบกับสถานีอ้างอิง ${refsTxt} พบว่า `;
  const noRef = res.rows.filter(r => r.b == null).map(r => r.pk);
  const tail = noRef.length ? (isEN ? ` No reference value for ${list(noRef, isEN)}.` : ` ไม่มีค่าอ้างอิงของ ${list(noRef, isEN)}`) : '';
  if (!rows.length) return head + (isEN ? 'no parameter has values at both.' : 'ไม่มี parameter ที่มีค่าทั้งสองฝั่ง') + tail;

  if (cfg.basis === 'station' || cfg.basis === 'loc') {
    /* per station, or (in a Field) per Location — the same rule with a different unit */
    const U = cfg.basis === 'loc' ? unitOf(cfg.unit || 'Location') : ST;
    const parts = [], same = [];
    rows.forEach(r => {
      const off = r.stations.filter(s => s.rel && s.rel.kind !== 'eq');
      const sim = r.stations.filter(s => s.rel && s.rel.kind === 'eq').map(s => s.st);
      if (!off.length) { same.push(r.pk); return; }
      const ref = `(${u(r.b, r.unit)})`;
      const named = g => list(g.map(s => `${s.st} (${u(s.val, r.unit)})`), isEN);
      if (off.length / r.stations.length * 100 <= cfg.thr) {
        /* a few stations: name each one, by direction */
        const hi = off.filter(s => s.rel.kind === 'hi'), lo = off.filter(s => s.rel.kind === 'lo');
        const bits = [];
        if (hi.length) bits.push(isEN ? `higher than the reference ${ref} at ${named(hi)}` : `มีค่าสูงกว่าค่าอ้างอิง ${ref} ที่${U.pre}${named(hi)}`);
        if (lo.length) bits.push(isEN ? `lower${hi.length ? '' : ` than the reference ${ref}`} at ${named(lo)}` : `มีค่าต่ำกว่า${hi.length ? '' : `ค่าอ้างอิง ${ref} `}ที่${U.pre}${named(lo)}`);
        parts.push(`${r.pk} ${bits.join(isEN ? ', and ' : ' และ')}${restTxt(sim, off.length, isEN, isEN ? 'similar to the reference' : 'มีค่าใกล้เคียงกับค่าอ้างอิง', cfg.thr, U)}`);
        return;
      }
      /* many stations: count them, and name the similar ones if they are the smaller group */
      const d = direction(off, isEN, U);
      parts.push(isEN
        ? `${r.pk} is ${d.verb} the reference ${ref} at ${who(off.length, r.stations.length, isEN, U)}${d.mix}${restTxt(sim, off.length, isEN, 'similar to the reference', cfg.thr, U)}`
        : (() => { const k = who(off.length, r.stations.length, false), w = whoTh(off.length, r.stations.length, k, U);
            return `${r.pk} ${k === 'some' ? `มี ${w} ที่มีค่า` : `${w} มีค่า`}${d.verb}ค่าอ้างอิง ${ref}${d.mix}${restTxt(sim, off.length, isEN, 'มีค่าใกล้เคียงกับค่าอ้างอิง', cfg.thr, U)}`; })());
    });
    let s = parts.join(isEN ? '; ' : ' ');
    if (same.length) s += (parts.length ? (isEN ? '; ' : ' ส่วน ') : '') + (isEN ? `${list(same, isEN)} ${same.length > 1 ? 'are' : 'is'} similar to the reference at every ${U.en1}` : `${list(same, isEN)} มีค่าใกล้เคียงกับค่าอ้างอิงทุก${U.sp}${U.th}`);
    return head + s + (isEN ? '.' : '') + tail;
  }

  const hi = rows.filter(r => r.rel.kind === 'hi'), lo = rows.filter(r => r.rel.kind === 'lo'), eq = rows.filter(r => r.rel.kind === 'eq');
  const say = (r, w) => isEN
    ? `${r.pk} averages ${u(r.a, r.unit)}, ${w} the reference (${u(r.b, r.unit)})`
    : `${r.pk} มีค่าเฉลี่ย ${u(r.a, r.unit)} ${w}ค่าอ้างอิง (${u(r.b, r.unit)})`;
  const parts = [];
  if (hi.length) parts.push(list(hi.map(r => say(r, isEN ? 'higher than' : 'สูงกว่า')), isEN));
  if (lo.length) parts.push(list(lo.map(r => say(r, isEN ? 'lower than' : 'ต่ำกว่า')), isEN));
  if (eq.length) parts.push(isEN
    ? `${list(eq.map(r => r.pk), isEN)} ${eq.length > 1 ? 'are' : 'is'} similar to the reference`
    : `${parts.length ? 'ส่วน ' : ''}${list(eq.map(r => r.pk), isEN)} มีค่าใกล้เคียงกับค่าอ้างอิง`);
  return head + parts.join(isEN ? '; ' : ' ') + (isEN ? '.' : '') + tail;
}

export function yearParagraph(t, loc, cfg, res, isEN) {
  const med = MEDIUM[t] || MEDIUM.sed;
  const y0 = cfg.years[0], y1 = cfg.years[cfg.years.length - 1];
  const head = isEN
    ? `${med.en[0].toUpperCase() + med.en.slice(1)} at ${loc}, ${y0}–${y1} (${cfg.years.length} years, Location mean): `
    : `ผลการตรวจวัดคุณภาพ${med.th}บริเวณ ${loc} ช่วงปี ${y0}–${y1} (${cfg.years.length} ปี ค่าเฉลี่ยของ Location) พบว่า `;
  const ok = res.filter(r => r.rel);
  const short = res.filter(r => !r.rel).map(r => r.pk);
  const tail = short.length ? (isEN ? ` ${list(short, isEN)}: fewer than 2 years with data.` : ` ${list(short, isEN)} มีข้อมูลไม่ถึง 2 ปีในช่วงนี้`) : '';
  if (!ok.length) return head + (isEN ? 'not enough years with data.' : 'ข้อมูลไม่พอเปรียบเทียบ') + tail;
  const moved = ok.filter(r => r.rel.kind !== 'eq'), flat = ok.filter(r => r.rel.kind === 'eq');
  const parts = moved.map(r => isEN
    ? `${r.pk} ${r.rel.kind === 'hi' ? 'rose' : 'fell'} from ${u(r.by[r.first], r.unit)} (${r.first}) to ${u(r.by[r.last], r.unit)} (${r.last})`
    : `${r.pk} ${r.rel.kind === 'hi' ? 'เพิ่มขึ้น' : 'ลดลง'}จาก ${u(r.by[r.first], r.unit)} (ปี ${r.first}) เป็น ${u(r.by[r.last], r.unit)} (ปี ${r.last})`);
  if (flat.length) parts.push(isEN
    ? `${list(flat.map(r => r.pk), isEN)} stayed about the same`
    : `${moved.length ? 'ส่วน ' : ''}${list(flat.map(r => r.pk), isEN)} มีค่าใกล้เคียงกันตลอดช่วง`);
  return head + parts.join(isEN ? '; ' : ' ') + (isEN ? '.' : '') + tail;
}

/* ── summary by another column of the data (Distance, Direction …) ── */

const DATE_LIKE = /\d{4}-\d{1,2}-\d{1,2}|\d{1,2}\/\d{1,2}\/\d{2,4}/;
/** leading number of a cell: "500", "500 m", "0–500 m" → 0… */
export function leadNumber(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const m = String(v ?? '').trim().match(/^[^\d-]*(-?\d+(?:\.\d+)?)/);
  return m ? parseFloat(m[1]) : null;
}
/** is this column numeric (most values start with a number and none look like dates)? */
export function isNumericCol(values) {
  const v = values.filter(x => x != null && String(x).trim() !== '');
  if (!v.length || v.some(x => DATE_LIKE.test(String(x)))) return false;
  return v.filter(x => leadNumber(x) != null).length / v.length >= 0.8;
}

/**
 * Group the Location's stations by a column and compare the group means.
 * stGroup: Map(station → cell value) for the chosen year.
 * cfg: { col, yr, pks, pct }
 * Numeric columns are ordered by value (more than 6 values → 3 bands of
 * stations); text columns are groups in natural order.
 */
export function compareByColumn(sm, loc, stGroup, cfg) {
  const vals = [...stGroup.values()];
  const numeric = !cfg.text && isNumericCol(vals); // cfg.text: named groups (Locations, Fields) never become number bands
  let groups; // [{ key, label, stations: Set }]
  if (numeric) {
    const pts = [...stGroup].map(([st, v]) => ({ st, n: leadNumber(v), label: String(v).trim() })).filter(p => p.n != null).sort((a, b) => a.n - b.n);
    const distinct = [...new Set(pts.map(p => p.n))];
    if (distinct.length > 6) {
      const k = 3, size = Math.ceil(pts.length / k);
      groups = Array.from({ length: k }, (_, i) => pts.slice(i * size, (i + 1) * size)).filter(g => g.length)
        .map(g => ({ key: g[0].n, label: g[0].n === g[g.length - 1].n ? g[0].label : `${g[0].n}–${g[g.length - 1].label}`, stations: new Set(g.map(p => p.st)) }));
    } else {
      groups = distinct.map(n => ({ key: n, label: pts.find(p => p.n === n).label, stations: new Set(pts.filter(p => p.n === n).map(p => p.st)) }));
    }
  } else {
    /* cfg.order: keep the file's own order (Surface, 20m, 40m, Bottom) instead of A–Z */
    const ord = k => { const i = cfg.order ? cfg.order.indexOf(k) : -1; return i < 0 ? Infinity : i; };
    const keys = [...new Set(vals.filter(v => v != null && String(v).trim() !== '').map(v => String(v).trim()))].sort((a, b) => ord(a) - ord(b) || natural(a, b));
    groups = keys.map(k => ({ key: k, label: k, stations: new Set([...stGroup].filter(([, v]) => String(v ?? '').trim() === k).map(([st]) => st)) }));
  }
  const rows = cfg.pks.map(pk => {
    let unit = '';
    const by = groups.map(g => {
      const v = sm.filter(x => x.loc === loc && x.pk === pk && x.yr === cfg.yr && g.stations.has(x.st));
      if (v.length) unit = unit || v[0].unit || '';
      return v.length ? mean(v.map(x => x.val)) : null;
    });
    const have = by.map((v, i) => ({ v, i })).filter(x => x.v != null);
    let pattern = null;
    if (have.length >= 2) {
      if (numeric) {
        const first = have[0].v, last = have[have.length - 1].v;
        const rel = relate(last, first, cfg.pct);
        const dec = have.every((x, j) => !j || x.v <= have[j - 1].v), inc = have.every((x, j) => !j || x.v >= have[j - 1].v);
        pattern = rel.kind === 'eq' ? 'flat' : dec ? 'dec' : inc ? 'inc' : 'none';
      } else {
        const hi = have.reduce((a, b) => b.v > a.v ? b : a), lo = have.reduce((a, b) => b.v < a.v ? b : a);
        pattern = relate(hi.v, lo.v, cfg.pct).kind === 'eq' ? 'flat' : 'spread';
      }
    }
    return { pk, unit, by, have, pattern };
  });
  return { numeric, groups, rows };
}

export function columnParagraph(t, loc, cfg, res, isEN) {
  const med = MEDIUM[t] || MEDIUM.sed;
  const labels = res.groups.map(g => g.label);
  /* cfg.unit: the groups are Locations / Fields — "เมื่อเปรียบเทียบระหว่าง Location ของ Field-North …" */
  const gw = cfg.unit ? (isEN ? `${cfg.unit}s` : cfg.unit) : (isEN ? 'groups' : 'กลุ่ม');
  const head = cfg.unit
    ? (isEN ? `${med.en[0].toUpperCase() + med.en.slice(1)} at ${loc} in ${cfg.yr}, ${cfg.unit} by ${cfg.unit} (${labels.length} ${gw}: ${list(labels, isEN)}): `
      : `เมื่อเปรียบเทียบระหว่าง ${cfg.unit} ของ ${loc} ปี ${cfg.yr} (${labels.length} ${gw}: ${list(labels, isEN)}) พบว่า `)
    : isEN
      ? `${med.en[0].toUpperCase() + med.en.slice(1)} at ${loc} in ${cfg.yr} by ${cfg.col} (${labels.length} groups: ${list(labels, isEN)}): `
      : `เมื่อพิจารณาตาม ${cfg.col} บริเวณ ${loc} ปี ${cfg.yr} (${labels.length} กลุ่ม: ${list(labels, isEN)}) พบว่า `;
  if (res.groups.length < 2) return isEN ? `${cfg.col} has only one value at ${loc} in ${cfg.yr}.` : `${cfg.col} มีค่าเดียวที่ ${loc} ปี ${cfg.yr} จึงเปรียบเทียบไม่ได้`;
  const parts = [], flat = [], none = [], short = [];
  res.rows.forEach(r => {
    if (!r.pattern) { short.push(r.pk); return; }
    const at = x => `${u(x.v, r.unit)} (${res.groups[x.i].label})`;
    if (r.pattern === 'flat') { flat.push(r.pk); return; }
    if (r.pattern === 'none') { none.push(r.pk); return; }
    if (r.pattern === 'dec' || r.pattern === 'inc') {
      const a = r.have[0], b = r.have[r.have.length - 1];
      parts.push(isEN
        ? `${r.pk} ${r.pattern === 'dec' ? 'decreases' : 'increases'} as ${cfg.col} increases, from ${at(a)} to ${at(b)}`
        : `${r.pk} มีค่า${r.pattern === 'dec' ? 'ลดลง' : 'เพิ่มขึ้น'}เมื่อ ${cfg.col} เพิ่มขึ้น จาก ${at(a)} เป็น ${at(b)}`);
    } else {
      const hi = r.have.reduce((a, b) => b.v > a.v ? b : a), lo = r.have.reduce((a, b) => b.v < a.v ? b : a);
      parts.push(isEN
        ? `${r.pk} is highest at ${res.groups[hi.i].label} (${u(hi.v, r.unit)}) and lowest at ${res.groups[lo.i].label} (${u(lo.v, r.unit)})`
        : `${r.pk} มีค่าเฉลี่ยสูงสุดที่ ${res.groups[hi.i].label} (${u(hi.v, r.unit)}) และต่ำสุดที่ ${res.groups[lo.i].label} (${u(lo.v, r.unit)})`);
    }
  });
  if (flat.length) parts.push(isEN ? `${list(flat, isEN)} ${flat.length > 1 ? 'are' : 'is'} similar across the ${gw}` : `${parts.length ? 'ส่วน ' : ''}${list(flat, isEN)} มีค่าใกล้เคียงกันทุก${cfg.unit ? ' ' : ''}${gw}`);
  if (none.length) parts.push(isEN ? `${list(none, isEN)} show${none.length > 1 ? '' : 's'} no clear pattern with ${cfg.col}` : `${list(none, isEN)} ไม่พบรูปแบบที่ชัดเจนตาม ${cfg.col}`);
  const tail = short.length ? (isEN ? ` ${list(short, isEN)}: not enough groups with data.` : ` ${list(short, isEN)} มีข้อมูลไม่พอเปรียบเทียบ`) : '';
  return head + parts.join(isEN ? '; ' : ' ') + (isEN ? '.' : '') + tail;
}
