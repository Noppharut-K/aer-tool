import test from 'node:test';
import assert from 'node:assert/strict';
import { readRows, progressLabel } from '../src/core/importData.js';
import { getState, setRaw, setColMap } from '../src/core/state.js';

test('CSV preserves UTF-8 and requests raw values for detection limits', () => {
  const csv = 'Station,Fe\nอ่าว,<0.02';
  const parser = {
    read(text, options) {
      assert.equal(text, csv);
      assert.deepEqual(options, { type: 'string', raw: true });
      return { SheetNames: ['first'], Sheets: { first: [{}] } };
    },
    utils: { sheet_to_json: sheet => sheet },
  };
  assert.equal(readRows(parser, 'test.CSV', new TextEncoder().encode(csv)).length, 1);
});

test('replacement clears old analysis and keeps the modules independent', () => {
  setRaw('sea', [{Fe: 1}], 'a.xlsx');
  setRaw('sed', [{Zn: 0}], 's.xlsx');
  const sea = getState('sea');
  setColMap('sea', {layout: 'wide'});
  assert.equal(progressLabel(sea, true), 'Ready to analyze · 1 row');
  sea.analyzed = true;
  sea.rows = [{Fe: 1}];
  assert.match(progressLabel(sea, false), /วิเคราะห์แล้ว/);
  setRaw('sea', [{Cu: 2}, {Cu: 3}], 'b.xlsx');
  assert.equal(sea.sourceName, 'b.xlsx');
  assert.equal(sea.colMap, null);
  assert.deepEqual(sea.rows, []);
  assert.equal(progressLabel(sea, false), 'รอจับคู่คอลัมน์ · 2 แถว');
  assert.equal(getState('sed').sourceName, 's.xlsx');
});
