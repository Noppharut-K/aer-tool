import test from 'node:test';
import assert from 'node:assert/strict';
import { isClassic } from '../src/utils/version.js';

test('the original URL and v5 bookmarks use the current workspace', () => {
  for (const search of ['', '?v=5', '?lang=th', '?v=']) {
    assert.equal(isClassic(search), false, search);
  }
});

test('only an explicit v4 selection opens the classic workspace', () => {
  assert.equal(isClassic('?v=4'), true);
  assert.equal(isClassic('?lang=th&v=4'), true);
  assert.equal(isClassic('?v=40'), false);
});
