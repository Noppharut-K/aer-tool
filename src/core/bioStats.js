import { isNumericValue } from './analysis.js';

// Retain empty cells as zero in the density pivot. A numeric prefix alone
// (e.g. "1,234" or "12abc") is not a measurement.
export function invalidBioRow(rows, station, replicate, density, group, taxon) {
  const missing = v => !String(v ?? '').trim();
  return rows.findIndex(row => {
    const d = row[density];
    return missing(row[station]) || missing(row[replicate]) ||
      (!missing(d) && (!isNumericValue(d) || Number(d) < 0)) ||
      (Number(d) > 0 && (missing(row[group]) || missing(row[taxon])));
  });
}

function bioRoundup0(x){
  x = parseFloat(x);
  if(isNaN(x)) return 0;
  /* Trim to 15 significant digits first, as Excel's ROUNDUP does — a mean
     of thirds that is exactly 980 can sum to 980.0000000000001 in floating
     point, which a bare Math.ceil would push up to 981. */
  x = Number(x.toPrecision(15));
  return x>=0 ? Math.ceil(x) : Math.floor(x);
}

function bioDominant(densMap){
  /* densMap = {name: density} */
  var max = -Infinity, tops=[];
  Object.keys(densMap).forEach(function(k){
    var v=parseFloat(densMap[k])||0;
    if(v>max){max=v;tops=[k];}
    else if(v===max&&v>0) tops.push(k);
  });
  return max>0 ? tops.join(' / ') : '';
}

/* Margalef d = (S − 1) / ln N — the plain formula, as in the lab workbooks, so a
   single taxon (S = 1) gives d = 0 (see the Method tab); only ln N = 0 (N = 1)
   is undefined. */
function bioMargalef(S, N){
  var lnN = Math.log(N);
  return lnN !== 0 ? (S-1)/lnN : NaN;
}

/* Mean of the defined values (NaN = index undefined for that sample) */
function bioMeanDefined(arr){
  var v = arr.filter(function(x){ return !isNaN(x); });
  return v.length ? v.reduce(function(a,b){ return a+b; }, 0)/v.length : NaN;
}

function bioCalcIndices(densities, groups){
  /* densities: array of numbers, groups: array of group strings (phylum/order) */
  var paired = densities.map(function(d,i){return{d:parseFloat(d)||0,g:groups?String(groups[i]||''):'ALL'};}).filter(function(x){return x.d>0;});
  var S = paired.length;
  if(S===0) return {N:NaN,S:0,H:NaN,R:NaN,E:NaN};
  /* group sum then roundup then total N */
  var gSum = {};
  paired.forEach(function(x){ gSum[x.g]=(gSum[x.g]||0)+x.d; });
  var N = Object.values(gSum).reduce(function(a,v){return a+bioRoundup0(v);},0);
  if(N<=0) return {N:NaN,S:0,H:NaN,R:NaN,E:NaN};
  var p = paired.map(function(x){return x.d/N;}).filter(function(v){return v>0;});
  var H = -p.reduce(function(a,pi){return a+pi*Math.log(pi);},0) || 0; /* || 0: no "-0" when S = 1 */
  var R = bioMargalef(S, N);
  var E = S>1 ? H/Math.log(S) : NaN;
  return {N:N,S:S,H:H,R:R,E:E};
}

function bioCalcIndicesDirect(densities){
  /* Phytoplankton, Zooplankton, Fish Larvae, Larvae: N = sum of densities directly */
  var dens = densities.map(function(d){return parseFloat(d)||0;}).filter(function(d){return d>0;});
  var S = dens.length;
  if(S===0) return {N:NaN,S:0,H:NaN,R:NaN,E:NaN};
  var N = dens.reduce(function(a,v){return a+v;},0);
  var p = dens.map(function(d){return d/N;}).filter(function(v){return v>0;});
  var H = -p.reduce(function(a,pi){return a+pi*Math.log(pi);},0) || 0; /* || 0: no "-0" when S = 1 */
  var R = bioMargalef(S, N);
  var E = S>1 ? H/Math.log(S) : NaN;
  return {N:N,S:S,H:H,R:R,E:E};
}

/* N for the diversity indices: Phytoplankton, Zooplankton, Fish Larvae and
   Larvae follow the lab workbooks (Diver sheets), where N is the plain sum of
   densities; Benthos rounds each Phylum up before summing. */
function bioIndicesFor(mod, dens, grps){
  return (mod==='benthos') ? bioCalcIndices(dens, grps) : bioCalcIndicesDirect(dens);
}


// Match the density pivot: one observation per upper group and taxon within a replicate.
export function sampleIndices(mod, rows, group, taxon, density) {
  const taxa = new Map();
  for (const row of rows) {
    const g = String(row[group] ?? '').trim();
    const name = String(row[taxon] ?? '').trim();
    const value = Number(row[density]);
    if (!g || !name || !Number.isFinite(value) || value <= 0) continue;
    const key = JSON.stringify([g, name]);
    if (!taxa.has(key)) taxa.set(key, {g, n:0});
    taxa.get(key).n += value;
  }
  const data = [...taxa.values()];
  return bioIndicesFor(mod, data.map(v => v.n), data.map(v => v.g));
}
export { bioRoundup0, bioDominant, bioMeanDefined, bioIndicesFor };
