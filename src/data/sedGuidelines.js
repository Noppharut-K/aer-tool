/**
 * sedGuidelines.js — sediment metal guidelines (mg/kg dry weight), as given
 * by the user (2026-11-27) from their report's standards table:
 *   SQG — "Sediment quality guidelines"
 *   ERL / ERM — "Proposed guidelines" (Effects Range-Low / -Median)
 * Barium, Iron and Manganese are N/A in every column, so they are left out;
 * Nickel has no SQG value.
 */

export const SED_GUIDELINE_SOURCES = { SQG: 'Sediment quality guidelines', ERL: 'Proposed guidelines', ERM: 'Proposed guidelines' };

export const SED_GUIDELINES = [
  { param: 'Arsenic',  sym: 'As', alias: [],                 SQG: 7,    ERL: 8.2,  ERM: 70 },
  { param: 'Cadmium',  sym: 'Cd', alias: [],                 SQG: 2,    ERL: 1.2,  ERM: 9.6 },
  { param: 'Chromium', sym: 'Cr', alias: ['Total Chromium'], SQG: 42,   ERL: 81,   ERM: 370 },
  { param: 'Copper',   sym: 'Cu', alias: [],                 SQG: 25,   ERL: 34,   ERM: 270 },
  { param: 'Mercury',  sym: 'Hg', alias: ['Total Mercury'],  SQG: 0.4,  ERL: 0.15, ERM: 0.71 },
  { param: 'Nickel',   sym: 'Ni', alias: [],                 SQG: null, ERL: 20.9, ERM: 51.6 },
  { param: 'Lead',     sym: 'Pb', alias: [],                 SQG: 52,   ERL: 46.7, ERM: 218 },
  { param: 'Zinc',     sym: 'Zn', alias: [],                 SQG: 102,  ERL: 150,  ERM: 410 },
];

/** Standard entries for one guideline row under a given parameter name */
export function sedGuidelineEntries(g, parameter, extra = {}) {
  return ['SQG', 'ERL', 'ERM'].filter(k => g[k] != null).map(k => ({
    parameter, tier: k, direction: 'max', value: g[k], unit: 'mg/kg', source: SED_GUIDELINE_SOURCES[k], ...extra,
  }));
}

const norm = s => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');

/** The data's own name for a guideline metal: "Arsenic", "As", "Arsenic (As)",
    "Total Mercury (Total Hg)", "Arsenic (mg/kg)" … Exact names win over
    "starts with"; hexavalent chromium never counts as total chromium. */
export function matchGuidelineParam(g, known) {
  const names = [g.param, g.sym, ...g.alias].map(norm);
  const exact = known.find(p => names.includes(norm(p)));
  if (exact) return exact;
  const symRe = new RegExp('\\(\\s*(total\\s+)?' + g.sym + '\\s*\\)', 'i');
  const loose = known.filter(p => !/hexa|cr\s*\(?\s*vi\b|\(vi\)|6\+/i.test(p) &&
    (symRe.test(p) || [g.param, ...g.alias].some(n => norm(p).startsWith(norm(n)))));
  return loose.length === 1 ? loose[0] : null;
}
