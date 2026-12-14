import test from 'node:test';
import assert from 'node:assert/strict';
import { calcStat, parseBdl } from '../src/core/analysis.js';
import { aggregate, getLocationLevelValues, getStationLevelValues } from '../src/core/comparisons.js';
import { getKnownParams, getState, setRaw, setColMap, setBdlMethod, setStandards } from '../src/core/state.js';
import { getLocationOverview } from '../src/core/report.js';
import { runCore } from '../src/core/runCore.js';
import { moduleRows } from '../src/core/importData.js';
import { invalidBioRow } from '../src/core/bioStats.js';
import { tTest, mannWhitneyU } from '../src/core/stats.js';
import { extractText } from '../src/core/reportExtract.js';
import { runChecks } from '../src/core/reportCheck.js';

function setup(t, raw, standards=[]) {
  setRaw(t,raw);
  setColMap(t,{layout:'long',fields:{st:'s',loc:'l',year:'y',paramName:'p',value:'v',mrl:'m',unit:'u'}});
  setStandards(t,standards);
  setBdlMethod(t,'exclude');
}

test('station and location medians use both middle readings without mutating inputs',()=>{
  const values=[9,3,1,4];
  assert.equal(aggregate(values,'median'),calcStat(values).med);
  assert.deepEqual(values,[9,3,1,4]);
  setup('sea',values.map((v,i)=>({p:'DO',l:'A',s:i<2?'S1':'S2',v,y:2023})));
  runCore('sea');
  assert.deepEqual(getStationLevelValues('sea','DO','median').map(s=>s.val),[6,2.5]);
  assert.equal(getLocationLevelValues('sea','DO','median')[0].val,4.25);
});

test('all BDL choices use valid row MRL, then embedded limit, then fallback',()=>{
  setup('sed',[{p:'Fe',v:'<0.4',m:0.2},{p:'Fe',v:'<0.4',m:-2},{p:'Fe',v:'ND'},{p:'Fe',v:0}],
    [{parameter:'Fe',value:1,direction:'max',bdlFallbackLimit:0.8}]);
  for(const [method,expected] of Object.entries({exclude:[0],zero:[0,0,0,0],half:[0.1,0.2,0.4,0],full:[0.2,0.4,0.8,0]})){
    setBdlMethod('sed',method);
    assert.deepEqual(runCore('sed').map(r=>r.val),expected);
    assert.equal(getState('sed').bdlSkipped.length,method==='exclude'?3:0);
  }
  for(const v of ['<1e-','<1.2.3','<0,02','<1E999'])assert.equal(parseBdl(v),null);
  assert.deepEqual(parseBdl('<= 1.2E-3 mg/L'),{limit:0.0012});
});

test('minimum and maximum thresholds include equality and count a station once per parameter',()=>{
  const standards=[['DO','min',4,'Watch'],['DO','min',3,'Critical'],['Fe','max',10,'Watch'],['Fe','max',20,'Critical']]
    .map(([parameter,direction,value,tier])=>({parameter,direction,value,tier}));
  setup('sea',[[' DO ',4],['DO',3.5],['DO',2],['Fe',10],['Fe',11],['Fe',22],['Other',0],[' ','bad']]
    .map(([p,v],i)=>({l:'A',s:'ST1',p,v,y:2020+i})),standards);
  assert.deepEqual(getKnownParams('sea'),['DO','Fe','Other']);
  assert.deepEqual(runCore('sea').map(r=>r.sc_status),['pass','exceed','exceed','pass','exceed','exceed','no_std']);
  const [loc]=getLocationOverview('sea');
  assert.deepEqual(loc.exceeding.map(e=>[e.pk,e.stations.length,e.stations[0].val,e.stations[0].tier]),[['DO',1,2,'Critical'],['Fe',1,22,'Critical']]);
});

test('wide and long inputs yield equivalent station readings',()=>{
  setup('sed',[{l:'A',s:'S',y:2020,p:'Zn',v:5},{l:'A',s:'S',y:2020,p:'Fe',v:0}]);
  const facts=r=>[r.loc,r.st,r.yr,r.pk,r.val,r.sc_status];
  const long=runCore('sed').map(facts);
  setRaw('sed',[{l:'A',s:'S',y:2020,Zn:5,Fe:0}]);
  setColMap('sed',{layout:'wide',fields:{loc:'l',st:'s',year:'y'},params:{Zn:'Zn',Fe:'Fe'}});
  assert.deepEqual(runCore('sed').map(facts),long);
});

test('mixed inputs separate the two known media without modifying source rows',()=>{
  const mixed=[{Envi_index:'Seawater'},{Envi_index:' sediment '}];
  assert.deepEqual(moduleRows(mixed,'sea'),[mixed[0]]);
  assert.deepEqual(moduleRows(mixed,'sed'),[mixed[1]]);
  assert.equal(mixed.length,2);
  const other=[...mixed,{Envi_index:''}];
  assert.equal(moduleRows(other,'sea'),other);
});

test('Biology accepts zero identifiers and rejects partial numbers and missing sample identifiers',()=>{
  const row={s:0,r:0,d:'1e3',g:'A',t:'B'};
  const check=r=>invalidBioRow([row,{...row,...r}],'s','r','d','g','t');
  assert.equal(check({d:0}),-1);
  for(const r of [{d:'10x'},{d:-1},{d:Infinity},{r:''},{s:null},{t:''}])assert.equal(check(r),1);
});

test('Welch and Mann-Whitney tests agree with SciPy two-sided reference results',()=>{
  const a=[1,2,3,4], b=[5,6,7,8];
  assert.ok(Math.abs(tTest(a,b).p-0.004659214943993929)<1e-9);
  assert.ok(Math.abs(mannWhitneyU(a,b).p-0.030382821976577504)<1e-6);
  for(const fn of [tTest,mannWhitneyU])assert.equal(fn(a,[1,2]).p,null);
});

test('Report Check detects duplicated words in pasted text',()=>{
  assert.ok(runChecks(extractText('Station Station 123 123.')).some(i=>i.cat==='dupword'));
});
