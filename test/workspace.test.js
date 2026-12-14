import test from 'node:test';
import assert from 'node:assert/strict';
import { audit, snapshot, summary } from '../src/core/workspace.js';
import { isNumericValue, parseBdl } from '../src/core/analysis.js';

test('audit distinguishes missing, invalid and non-detect readings', () => {
  const raw = [{s:'A',x:'<0.02'}, {s:'',x:'bad'}, {s:'B',x:null}];
  const result = audit(raw,{fields:{st:'s'},params:{x:'x'}},true);
  assert.equal(result.valid,1);
  assert.equal(result.issues.length,3);
  assert.equal(isNumericValue('Infinity'),false);
  assert.equal(parseBdl('<..'),null);
  assert.equal(parseBdl('<1e-3').limit,0.001);
  assert.equal(audit([{s:'A',p:'',x:1}],{layout:'long',fields:{st:'s',paramName:'p',value:'x'}},true).valid,0);
});

test('summary separates units and unevaluated readings', () => {
  const s = summary(['pass','exceed','null'].map((sc_status,i)=>({pk:'Fe',unit:i===2?'ug':'mg',val:i,sc_status})),1,true);
  assert.deepEqual([s.pass,s.exceed,s.unknown],[1,1,1]);
  assert.deepEqual(s.table[0],['Fe','mg',2,0,0.5,1,2,1]);
  assert.equal(s.table.length,2);
});

test('project copies isolate drafts and omit derived rows', () => {
  const input = {raw:[{x:2}],briefDrafts:{th:{text:'A'}},rows:[{}],analyzed:true};
  const copy = snapshot(input);
  input.briefDrafts.th.text='B';
  assert.equal(copy.briefDrafts.th.text,'A');
  assert.equal(copy.rows,undefined);
  assert.equal(copy.analyzed,undefined);
});

test('the mapping audit flags incompatible units and repeated station codes across locations',()=>{
  const rows=[{l:'Gulf',s:'A',p:'Zn',v:2,u:'mg/L'},{l:'Basin',s:'A',p:'Zn',v:1,u:'µg/L'}];
  const result=audit(rows,{layout:'long',fields:{loc:'l',st:'s',paramName:'p',value:'v',unit:'u'}},true);
  assert.equal(result.issues.length,2);
  assert.equal(result.valid,2);
});

test('named copies isolate their location summary settings',()=>{
  const input={locationSummaries:{sea:{shown:['A'],cfg:[['A',{pdf:true}]]}}};
  const copy=snapshot(input);
  input.locationSummaries.sea.cfg[0][1].pdf=false;
  assert.equal(copy.locationSummaries.sea.cfg[0][1].pdf,true);
});
