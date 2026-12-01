/**
 * actions.js — Export Excel, Download Template
 */

import { LANG } from '../utils/lang.js';
import { getState, getStandards } from '../core/state.js';
import { TYPE_CFG } from '../core/standards.js';
import { LOCSUM_TYPES, locSummarySheets } from './locSummaryUI.js';
import { repSheets } from './locReportUI.js';
import { mmSheet } from './minMaxUI.js';
import { filteredRows } from './overviewFilter.js';

const CORE_HEADERS = ['Year', 'Project', 'Location', 'Station', 'N_UTM', 'E_UTM', 'Direction from platform'];

export function downloadTemplate(t) {
  const isEN = LANG === 'en';
  const cfg = TYPE_CFG[t];
  const headers = [...CORE_HEADERS];
  if (t === 'sea') headers.push('Depth level');
  const standards = getStandards(t);
  const paramHeaders = standards.length ? [...new Set(standards.map(s => s.parameter))] : ['Parameter1', 'Parameter2'];
  headers.push(...paramHeaders);

  const example = {};
  headers.forEach(h => { example[h] = ''; });
  example['Year'] = 2024;
  example['Project'] = 'Sample Project';
  example['Location'] = 'Loc-A';
  example['Station'] = 'ST-A01';
  example['N_UTM'] = 0; example['E_UTM'] = 0;
  example['Direction from platform'] = 'N';
  if (t === 'sea') example['Depth level'] = 'Surface';
  paramHeaders.forEach(p => { example[p] = ''; });

  const wb = window.XLSX.utils.book_new();
  const ws = window.XLSX.utils.json_to_sheet([example], { header: headers });
  ws['!cols'] = headers.map(h => ({ wch: Math.max(h.length + 2, 12) }));
  window.XLSX.utils.book_append_sheet(wb, ws, 'Template');
  window.XLSX.writeFile(wb, `${cfg.name}_Template_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export function doExport(t) {
  const state = getState(t);
  if (!state.analyzed || !state.rows.length) return;
  const isEN = LANG === 'en';
  const cfg = TYPE_CFG[t];
  /* Project / Year / Location filter on Data Overview (Sediment) applies to the export too */
  const hasProj = state.rows.some(r => r.proj && r.proj !== '—');
  const rows = filteredRows(t).map(r => ({
    ...(hasProj ? { Project: r.proj } : {}),
    Year: r.yr, Location: r.loc, Station: r.st,
    ...(t === 'sea' ? { 'Depth level': r.wl } : {}),
    Direction: r.direction,
    Parameter: r.pk, Value: r.val, Unit: r.unit,
    Status: r.sc_status === 'exceed' ? (isEN ? 'Exceeding' : 'เกิน') : r.sc_status === 'pass' ? (isEN ? 'Within limits' : 'ปกติ') : (isEN ? 'Not yet set' : 'ยังไม่ตั้งมาตรฐาน'),
    Tier: r.sc_tier || '',
  }));
  const wb = window.XLSX.utils.book_new();
  const ws = window.XLSX.utils.json_to_sheet(rows);
  window.XLSX.utils.book_append_sheet(wb, ws, 'Data');

  const stdRows = getStandards(t).map(s => ({
    Parameter: s.parameter, Tier: s.tier || '', Direction: s.direction, Value: s.value, Unit: s.unit, Source: s.source,
  }));
  if (stdRows.length) {
    const ws2 = window.XLSX.utils.json_to_sheet(stdRows);
    window.XLSX.utils.book_append_sheet(wb, ws2, isEN ? 'Standards' : 'มาตรฐาน');
  }
  if (LOCSUM_TYPES.includes(t)) {
    const S = locSummarySheets(t, isEN, filteredRows(t));
    const ws3 = window.XLSX.utils.json_to_sheet(S.overview);
    ws3['!cols'] = S.overviewCols.map(w => ({ wch: w }));
    window.XLSX.utils.book_append_sheet(wb, ws3, isEN ? 'Location summary' : 'สรุปราย Location');
    if (S.detail.length) {
      const ws4 = window.XLSX.utils.json_to_sheet(S.detail);
      ws4['!cols'] = S.detailCols.map(w => ({ wch: w }));
      ws4['!autofilter'] = { ref: ws4['!ref'] };
      window.XLSX.utils.book_append_sheet(wb, ws4, isEN ? 'Exceedances' : 'รายละเอียดที่เกินมาตรฐาน');
    }
    /* Min–Max per Project → Field, Field → Location, Location → Station, by year */
    const MM = mmSheet(t, isEN, filteredRows(t));
    if (MM.rows.length) {
      const wsM = window.XLSX.utils.json_to_sheet(MM.rows);
      wsM['!cols'] = MM.cols.map(w => ({ wch: w }));
      wsM['!autofilter'] = { ref: wsM['!ref'] };
      window.XLSX.utils.book_append_sheet(wb, wsM, 'Min-Max');
    }
    /* the report summaries written in the Location card (with the user's own edits) */
    /* Project, Field and Location cards, in that order */
    const all = ['proj', 'field', 'loc'].map(lv => repSheets(lv === 'loc' ? t : `${t}@${lv}`, isEN));
    const RS = { text: all.flatMap(x => x.text), tables: all.flatMap(x => x.tables), textCols: all[0].textCols, tablesCols: all[0].tablesCols };
    if (RS.text.length) {
      const ws5 = window.XLSX.utils.json_to_sheet(RS.text);
      ws5['!cols'] = RS.textCols.map(w => ({ wch: w }));
      window.XLSX.utils.book_append_sheet(wb, ws5, isEN ? 'Report summary' : 'สรุปรายงาน');
      const ws6 = window.XLSX.utils.aoa_to_sheet(RS.tables);
      ws6['!cols'] = RS.tablesCols.map(w => ({ wch: w }));
      window.XLSX.utils.book_append_sheet(wb, ws6, isEN ? 'Summary tables' : 'ตารางเทียบ (สรุปรายงาน)');
    }
  }
  window.XLSX.writeFile(wb, `${cfg.name}_Export_${new Date().toISOString().slice(0, 10)}.xlsx`);
}
