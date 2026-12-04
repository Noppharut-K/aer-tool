/**
 * autoSummaryUI.js — "สรุปอัตโนมัติจากระบบ": a short overview written by rules
 * (no AI, no network) for each open row of the Project / Field / Location
 * cards. It reads the data and the standards only — none of the user's
 * summary settings — so every number in it comes straight from the file.
 *
 * Wording follows the report rules: neutral, no percentages; a few units are
 * named, many are counted ("6 จาก 10 สถานี").
 */

import { fmtVal } from '../core/analysis.js';
import { LV, remapRows } from './locReportUI.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const blank = v => v == null || v === '—' || String(v).trim() === '';
const natural = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });

/* the unit one level down: what "where" means at each level */
const subOf = (lv, r) => lv === 'proj' ? (blank(r.area) ? String(r.loc0) : String(r.area)) : lv === 'field' ? String(r.loc0) : String(r.st);
const UNIT = { loc: { th: 'สถานี', en: 'station' }, field: { th: 'Location', en: 'Location' }, proj: { th: 'Field', en: 'Field' } };
/* a station's own name (Field / Project rows prefix duplicates with their Location) */
const ownSt = r => r.loc0 != null && String(r.st).startsWith(String(r.loc0) + ' · ') ? String(r.st).slice(String(r.loc0).length + 3) : String(r.st);

const yearsText = ys => !ys.length ? '—' : ys.length === 1 ? String(ys[0]) : ys.length === ys[ys.length - 1] - ys[0] + 1 ? ys[0] + '–' + ys[ys.length - 1] : ys.join(', ');
/** years with runs of 3+ in a row written as ranges: [2019, 2020, 2021, 2022, 2024] → ["2019–2022", "2024"] */
const yearRuns = ys => { const out = []; let i = 0;
  while (i < ys.length) { let j = i; while (j + 1 < ys.length && ys[j + 1] === ys[j] + 1) j++;
    if (j - i >= 2) out.push(ys[i] + '–' + ys[j]); else for (let k = i; k <= j; k++) out.push(String(ys[k]));
    i = j + 1; }
  return out; };
/** "A, B และ C" / "A, B and C" */
const andList = (xs, isEN) => xs.length <= 1 ? xs.join('') : xs.slice(0, -1).join(', ') + (isEN ? ' and ' : ' และ ') + xs[xs.length - 1];
/** names, cut after `max` with "and k more" */
const someNames = (xs, isEN, max = 6) => xs.length <= max ? andList(xs, isEN) : xs.slice(0, max).join(', ') + (isEN ? ` and ${xs.length - max} more` : ` และอีก ${xs.length - max}`);
const shortStd = s => s?.tier || s?.source || '';
const limitText = (s, isEN) => !s ? '' : (s.direction === 'min' ? (isEN ? '≥ ' : 'ไม่ต่ำกว่า ') : (isEN ? '≤ ' : 'ไม่เกิน ')) + s.value + (s.unit ? ' ' + s.unit : '');

/* plain text per card id + group, for the copy button */
const TEXT = new Map();
export const autoText = (id, g) => TEXT.get(id + '\u0001' + g) || '';

/** the summary as { intro, items: [one line per exceeding parameter], outro } */
function build(id, L, rows, isEN) {
  const lv = LV(id), U = UNIT[lv][isEN ? 'en' : 'th'];
  const G = remapRows(id, rows).filter(r => String(r.loc) === String(L.loc));
  const yrs = yearsText(L.years);
  const nSt = L.stations.length;
  const stTxt = isEN ? `${nSt} station${nSt > 1 ? 's' : ''}` : `${nSt} สถานี`;
  const pTxt = isEN ? `${L.params.length} parameters (${L.withStd} with a standard)` : `${L.params.length} parameter (มีเกณฑ์มาตรฐานให้เทียบ ${L.withStd} parameter)`;

  /* 1 — what the row covers */
  let intro;
  if (lv === 'loc') {
    intro = isEN ? `${L.loc} has data for ${yrs} from ${stTxt}, covering ${pTxt}.`
      : `${L.loc} มีข้อมูลปี ${yrs} จาก ${stTxt} ตรวจวัด ${pTxt}`;
  } else {
    const locs = L.members?.locs || [], fields = L.members?.fields || [];
    const parts = lv === 'proj' && fields.length
      ? (isEN ? `${fields.length} Field${fields.length > 1 ? 's' : ''} (${someNames(fields, isEN)}) with ${locs.length} Location${locs.length > 1 ? 's' : ''}` : `${fields.length} Field (${someNames(fields, isEN)}) มี ${locs.length} Location`)
      : (isEN ? `${locs.length} Location${locs.length > 1 ? 's' : ''} (${someNames(locs, isEN)})` : `${locs.length} Location (${someNames(locs, isEN)})`);
    intro = isEN ? `${L.loc} is made of ${parts}, ${stTxt} in all, with data for ${yrs}, covering ${pTxt}.`
      : `${L.loc} ประกอบด้วย ${parts} รวม ${stTxt} มีข้อมูลปี ${yrs} ตรวจวัด ${pTxt}`;
  }

  /* 2 — exceedances, one line per parameter, widest first */
  const items = [];
  let head;
  if (!L.withStd) {
    head = isEN ? 'No standard is set yet, so nothing has been compared.' : 'ยังไม่ได้ตั้งเกณฑ์มาตรฐาน จึงยังไม่ได้เทียบว่าเกินเกณฑ์หรือไม่';
  } else if (!L.exceeding.length) {
    head = isEN ? 'Every parameter with a standard stayed within it in every year.' : 'ทุก parameter ที่มีเกณฑ์อยู่ในเกณฑ์มาตรฐานทุกปี';
  } else {
    const pks = L.exceeding.map(e => e.pk);
    /* a minimum standard (e.g. DO) is failed by going under it, so "over" alone would be wrong */
    const anyMin = L.exceeding.some(e => e.stds?.[0]?.direction === 'min');
    head = isEN ? `${pks.length} parameter${pks.length > 1 ? 's' : ''} ${anyMin ? 'did not meet' : 'went over'} a standard: ${andList(pks, isEN)}.`
      : `พบ ${pks.length} parameter ${anyMin ? 'ไม่เป็นไปตาม' : 'เกิน'}เกณฑ์มาตรฐาน ได้แก่ ${andList(pks, isEN)}`;
    const lines = L.exceeding.map(e => {
      const mine = G.filter(r => r.pk === e.pk && typeof r.val === 'number');
      const over = mine.filter(r => r.sc_status === 'exceed');
      const where = [...new Set(over.map(r => subOf(lv, r)))].sort(natural);
      const m = lv === 'loc' ? e.measured : new Set(mine.map(r => subOf(lv, r))).size;
      const n = where.length;
      /* where: every unit / a few named / counted */
      const whereTxt = n >= m && m === 1
        ? (isEN ? `at ${where[0]}` : `ที่ ${where[0]}`)
        : n >= m
        ? (isEN ? `at every ${U} measured (${m})` : (U === 'สถานี' ? `ทุกสถานีที่ตรวจวัด (${m} สถานี)` : `ทุก ${U} ที่ตรวจวัด (${m} ${U})`))
        : n <= 3 || n <= m * 0.1
          ? (isEN ? `at ${andList(where, isEN)} (${n} of ${m} ${U}s)` : `ที่ ${andList(where, isEN)} (${n} จาก ${m} ${U})`)
          : (isEN ? `at ${n} of ${m} ${U}s` : `ที่ ${n} จาก ${m} ${U}`);
      /* when: every year it was measured, or which years */
      const lowIsBad = e.stds?.[0]?.direction === 'min';
      const measuredYrs = [...new Set(mine.map(r => r.yr).filter(y => y != null))].sort((a, b) => a - b);
      const overYrs = [...new Set(over.map(r => r.yr).filter(y => y != null))].sort((a, b) => a - b);
      const whenTxt = !overYrs.length ? '' : overYrs.length === measuredYrs.length && measuredYrs.length > 1
        ? (isEN ? 'in every year' : 'พบทุกปี')
        : (isEN ? `in ${andList(yearRuns(overYrs), isEN)}` : `พบปี ${andList(yearRuns(overYrs), isEN)}`);
      /* the worst reading and the standard it went over */
      const worst = over.reduce((a, r) => !a || (lowIsBad ? r.val < a.val : r.val > a.val) ? r : a, null);
      let worstTxt = '';
      if (worst) {
        const s = e.stations.find(x => String(x.st) === String(worst.st));
        const std = s?.over?.[0];
        const at = lv === 'loc' ? ownSt(worst) : `${ownSt(worst)} (${worst.loc0})`;
        const unit = e.unit ? ' ' + e.unit : '';
        worstTxt = isEN
          ? `${lowIsBad ? 'lowest' : 'highest'} ${fmtVal(worst.val)}${unit} at ${at}${worst.yr != null ? ' in ' + worst.yr : ''}${std ? ` (${shortStd(std)} ${limitText(std, isEN)})` : ''}`
          : `ค่า${lowIsBad ? 'ต่ำ' : 'สูง'}สุด ${fmtVal(worst.val)}${unit} ที่ ${at}${worst.yr != null ? ' ปี ' + worst.yr : ''}${std ? ` (เกณฑ์ ${shortStd(std)} ${limitText(std, isEN)})` : ''}`;
      }
      const text = isEN ? `${e.pk}: ${lowIsBad ? 'below' : 'over'} ${whereTxt}${whenTxt ? ', ' + whenTxt : ''}${worstTxt ? '; ' + worstTxt : ''}.`
        /* one bracket, not two side by side: "(3 จาก 8 สถานี, พบทุกปี)" */
        : `${e.pk} ${lowIsBad ? 'ต่ำกว่า' : 'เกิน'}เกณฑ์${!whenTxt ? whereTxt : whereTxt.endsWith(')') ? `${whereTxt.slice(0, -1)}, ${whenTxt})` : `${whereTxt} (${whenTxt})`}${worstTxt ? ' ' + worstTxt : ''}`;
      return { n, m, text };
    });
    lines.sort((a, b) => b.n / b.m - a.n / a.m || b.n - a.n).forEach(x => items.push(x.text));
  }

  /* 3 — the rest, and anything worth checking */
  const outro = [];
  if (L.withStd && L.exceeding.length) {
    const ex = new Set(L.exceeding.map(e => e.pk));
    const within = [...new Set(L.standards.flatMap(s => s.params))].filter(pk => !ex.has(pk)).sort(natural);
    if (within.length) outro.push(isEN ? `The other ${within.length} parameter${within.length > 1 ? 's' : ''} with a standard stayed within it: ${someNames(within, isEN, 8)}.`
      : `parameter อื่นที่มีเกณฑ์อีก ${within.length} parameter อยู่ในเกณฑ์ ได้แก่ ${someNames(within, isEN, 8)}`);
  }
  const susp = L.exceeding.reduce((a, e) => a + e.stations.filter(s => s.susp?.length).length, 0);
  if (susp) outro.push(isEN ? `${susp} reading${susp > 1 ? 's look' : ' looks'} suspicious (far above the limit or the usual level) — worth checking units and the lab sheet.`
    : `มีค่าที่น่าสงสัย ${susp} ค่า (สูงกว่าเกณฑ์หรือค่าปกติมาก) ควรตรวจหน่วยหรือต้นฉบับจากแล็บ`);
  return { intro, head, items, outro };
}

/** the box under an open card row ('' without rows) */
export function autoSumHtml(id, L, rows, isEN, colspan) {
  if (!rows) return '';
  const S = build(id, L, rows, isEN);
  TEXT.set(id + '\u0001' + String(L.loc), S.intro + ' ' + S.head + (S.items.length ? '\n' + S.items.map(x => '• ' + x).join('\n') : '') + (S.outro.length ? '\n' + S.outro.join(' ') : ''));
  return `<tr class="locsum-autorow"><td colspan="${colspan}"><div class="locsum-auto">
    <div class="locsum-autohd">
      <span class="locsum-autotag"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/></svg>${isEN ? 'Automatic summary' : 'สรุปอัตโนมัติจากระบบ'}</span>
      <span class="locsum-autonote">${isEN ? 'Written by the program from the data and standards — not from your summary settings, no AI. Check before use.' : 'โปรแกรมเขียนจากข้อมูลและเกณฑ์มาตรฐานโดยตรง ไม่ขึ้นกับการตั้งค่าในปุ่ม "สรุป" และไม่ได้ใช้ AI · ควรตรวจก่อนนำไปใช้'}</span>
      <button type="button" class="btn locsum-autocopy" data-loc="${esc(L.loc)}">${isEN ? 'Copy' : 'คัดลอก'}</button>
    </div>
    <p>${esc(S.intro)} ${esc(S.head)}</p>
    ${S.items.length ? `<ul>${S.items.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
    ${S.outro.length ? `<p>${S.outro.map(esc).join(' ')}</p>` : ''}
  </div></td></tr>`;
}
