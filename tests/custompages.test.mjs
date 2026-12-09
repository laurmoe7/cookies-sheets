// The player's own pages (Custom tab): uses a day, rest, old or damaged saves, and the sheet search.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blankPage, blankEntry, usesMax, usesLeft, spendUse, pageName, restCustomPages } from '../web/js/custompages.js';
import { newCharacter, migrate } from '../web/js/model.js';
import { fullRest } from '../web/js/rest.js';
import { buildIndex, searchIndex } from '../web/js/searchindex.js';

test('uses a day: left is the maximum less the spent ones, and spending stays between none and all', () => {
  const e = { ...blankEntry(), name: 'Surge', perDay: 3 };
  assert.equal(usesLeft(e), 3, '3 a day, none spent');
  assert.equal(spendUse(e), 2, '3 - 1');
  spendUse(e); spendUse(e);
  assert.equal(spendUse(e), 0, 'a 4th use of 3 does nothing');
  assert.equal(e.used, 3, 'never more spent than it has');
  assert.equal(spendUse(e, -1), 1, 'one given back: 3 - 2');
  spendUse(e, -5);
  assert.equal(e.used, 0, 'never below none spent');
});

test('an entry with no uses a day is not counted', () => {
  const e = blankEntry();
  assert.equal(usesMax(e), 0, 'the box is empty');
  assert.equal(usesLeft(e), 0);
  assert.equal(usesMax({ perDay: -2 }), 0, 'a negative number counts as none');
  assert.equal(usesLeft({ perDay: 2, used: 5 }), 0, 'the maximum was lowered under what was spent: 0, not -3');
});

test('unnamed pages are numbered', () => {
  assert.equal(pageName(blankPage(), 1), 'Page 2');
  assert.equal(pageName(blankPage(' Mythic '), 0), 'Mythic');
});

test('a rest gives the uses back and says so', () => {
  const c = newCharacter();
  c.customPages = [{ ...blankPage('Mythic'), entries: [{ ...blankEntry(), name: 'Surge', perDay: 3, used: 2 }, { ...blankEntry(), name: 'Hard to Kill' }] },
    { ...blankPage('Boons'), entries: [{ ...blankEntry(), name: 'Luck', perDay: 1, used: 1 }] }];
  assert.equal(restCustomPages(structuredClone(c)), 2, 'Surge and Luck had uses spent; Hard to Kill is not counted');
  const said = fullRest(c, { maxHp: 10, level: 1 });
  assert.deepEqual(said, ['uses back on 2 custom abilities']);
  assert.deepEqual(c.customPages.flatMap(p => p.entries.map(e => e.used)), [0, 0, 0]);
});

test('old saves get an empty list, and a damaged page still opens', () => {
  const old = newCharacter();
  delete old.customPages;
  assert.deepEqual(migrate(old).customPages, []);
  const bad = newCharacter();
  bad.customPages = [null, { name: 'Sanity' }, { name: 5, entries: ['x', { name: 'Dread' }] }];
  migrate(bad);
  assert.deepEqual(bad.customPages, [
    { name: 'Sanity', text: '', entries: [] },
    { name: '5', text: '', entries: [{ name: 'Dread', tag: '', notes: '', perDay: '', used: 0 }] },
  ]);
});

test('the sheet search finds a page\'s abilities and notes, and says which page to open', () => {
  const c = newCharacter();
  c.customPages = [blankPage('Boons'), { name: 'Mythic', text: 'Tier 2, earned at the Starstone', entries: [{ ...blankEntry(), name: 'Mythic Surge', tag: 'Immediate', notes: 'add 1d6 to a d20 roll' }] }];
  const idx = buildIndex(c);
  const surge = searchIndex(idx, 'surge')[0];
  assert.deepEqual([surge.kind, surge.name, surge.tab, surge.page], ['Mythic', 'Mythic Surge', 'custom', 1]);
  assert.equal(searchIndex(idx, 'immediate')[0].name, 'Mythic Surge', 'by its label');
  assert.deepEqual([searchIndex(idx, 'starstone')[0].kind, searchIndex(idx, 'starstone')[0].page], ['Custom page', 1]);
});
