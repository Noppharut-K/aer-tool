import test from 'node:test';
import assert from 'node:assert/strict';
import {calcStat} from '../src/core/analysis.js';
import {sampleIndices,bioMeanDefined,bioRoundup0,bioDominant} from '../src/core/bioStats.js';
import {compareBooks} from '../src/core/verify.js';

test('median of even and odd samples, population deviation',()=>{
  assert.deepEqual(calcStat([4,1,2,3]),{n:4,mean:2.5,med:2.5,min:1,max:4,sd:Math.sqrt(1.25)});
  assert.equal(calcStat([9,0,1]).med,1);
});
test('one taxon in two rows contributes one share of the replicate',()=>{
  const data=[{g:'A',t:'a',d:1},{g:'A',t:'a',d:2},{g:'A',t:'b',d:1},{g:'B',t:'c',d:0}];
  for (const mod of ['benthos','phyto','zoo','larvae','larvae2']) {
    const r=sampleIndices(mod,data,'g','t','d');
    assert.equal(r.S,2);
    assert.equal(r.N,4);
    assert.ok(Math.abs(r.H-0.5623351446188083)<1e-12);
    assert.ok(Math.abs(r.E-0.8112781244591328)<1e-12);
    assert.ok(Math.abs(r.R-0.7213475204444817)<1e-12);
  }
});
test('group rounding is applied only to Benthos index denominator',()=>{
  const data=[{g:'A',t:'a',d:1.5},{g:'B',t:'b',d:1.5}];
  assert.equal(sampleIndices('benthos',data,'g','t','d').N,4);
  assert.equal(sampleIndices('phyto',data,'g','t','d').N,3);
  assert.equal(bioRoundup0(980.0000000000001),980);
});
test('undefined values stay distinct from zero and ties are retained',()=>{
  const r=sampleIndices('zoo',[{g:'A',t:'a',d:1}],'g','t','d');
  assert.equal(r.H,0);
  assert.ok(Number.isNaN(r.E)&&Number.isNaN(r.R));
  assert.equal(bioMeanDefined([0,NaN,2]),1);
  assert.equal(bioDominant({a:2,b:2,c:1}),'a / b');
});
test('Excel comparison counts missing cells, uncalculated formulas and different values',()=>{
  const book=sheet=>({SheetNames:['A'],Sheets:{A:sheet}});
  const r=compareBooks(book({A1:{v:0},A2:{v:'2.00'},B1:{v:3}}),book({A2:{v:2},B1:{v:4},C2:{f:'SUM(A1:A2)'}}));
  assert.equal(r.checked,4);
  assert.equal(r.mismatches,3);
  assert.equal(compareBooks(book({A1:{v:'001'}}),book({A1:{v:1}})).mismatches,1);
});
test('a missing empty sheet or unavailable formula result cannot pass verification',()=>{
  const book={SheetNames:['Data'],Sheets:{Data:{A1:{f:'SUM(B1:B2)'}}}};
  assert.equal(compareBooks(book,book).mismatches,1);
  const extra={SheetNames:['Data','Empty'],Sheets:{...book.Sheets,Empty:{}}};
  assert.equal(compareBooks(book,extra).mismatches,2);
});
