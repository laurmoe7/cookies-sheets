// The player's own pages (Custom tab): uses a day, rest, old or damaged saves, and the sheet search.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blankPage, blankEntry, blankStat, usesMax, usesLeft, spendUse, pageName, restCustomPages, hasMax, stepStat, rollVars, parseRolls } from '../web/js/custompages.js';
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
  assert.deepEqual(said, ['2 custom page counters refilled']);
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
    { name: 'Sanity', text: '', entries: [], stats: [] },
    { name: '5', text: '', entries: [{ name: 'Dread', tag: '', notes: '', roll: '', perDay: '', used: 0 }], stats: [] },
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

test('an attribute with a maximum stays between 0 and it; one without is a free number', () => {
  const power = { ...blankStat(), name: 'Mythic power', cur: 6, max: 7 };
  assert.equal(hasMax(power), true);
  assert.equal(stepStat(power, 1), 7, '6 + 1');
  assert.equal(stepStat(power, 1), 7, 'already at its maximum of 7');
  assert.equal(stepStat(power, -9), 0, 'never below 0');
  const tier = { ...blankStat(), name: 'Tier', cur: 0 };
  assert.equal(hasMax(tier), false, 'the max box is empty');
  assert.equal(stepStat(tier, -2), -2, 'no maximum, no limits');
  assert.equal(hasMax({ max: 0 }), true, 'a maximum of 0 is still a maximum');
});

test('a rest fills only the attributes marked for it', () => {
  const c = newCharacter();
  c.customPages = [{ ...blankPage('Mythic'), stats: [
    { name: 'Mythic power', cur: 2, max: 7, rest: true }, { name: 'Sanity', cur: 40, max: 60, rest: false }, { name: 'Tier', cur: 3, max: '', rest: true }] }];
  assert.equal(restCustomPages(c), 1, 'only Mythic power changes');
  assert.deepEqual(c.customPages[0].stats.map(x => x.cur), [7, 40, 3]);
});

const D = { abilities: { str: { mod: 4 }, dex: { mod: -1 }, con: { mod: 0 }, int: { mod: 0 }, wis: { mod: 0 }, cha: { mod: 2 } }, level: 9, bab: 6 };
const withStats = () => { const c = newCharacter(); c.customPages = [{ ...blankPage('Mythic'), stats: [{ name: 'Mythic Tier', cur: 3, max: '' }, { name: 'Power', cur: 2, max: 9 }] }]; return c; };

test('a roll formula takes its numbers from the attributes and from the sheet', () => {
  const v = rollVars(withStats(), D);
  assert.deepEqual([v.str, v.dex, v.level, v.bab, v['mythic tier'], v.power, v['power|max']], [4, -1, 9, 6, 3, 2, 9]);
  assert.deepEqual(parseRolls('Attack: 1d20 + @{bab} + @{str} + @{Mythic Tier}; Damage: 2d6+@{str}', v),
    [{ label: 'Attack', expr: '1d20+6+4+3' }, { label: 'Damage', expr: '2d6+4' }], 'bab 6, Str +4, tier 3');
  assert.deepEqual(parseRolls('@{mythic  tier}d6 + @{Power|max}', v), [{ label: '', expr: '3d6+9' }], 'names ignore case and spacing; an attribute can be the number of dice');
  assert.deepEqual(parseRolls('d20+@{dex}', v), [{ label: '', expr: 'd20-1' }], 'a negative modifier: +-1 is -1');
  assert.deepEqual(parseRolls('d20-@{dex}', v), [{ label: '', expr: 'd20+1' }], 'minus a negative adds');
  assert.deepEqual(parseRolls('5+1d6', v), [{ label: '', expr: '+5+1d6' }], 'a leading number keeps its place in the total');
  assert.deepEqual(parseRolls('  ', v), []);
});

test('an attribute named like a sheet number wins over it', () => {
  const c = withStats(); c.customPages[0].stats.push({ name: 'Level', cur: 2, max: '' });
  assert.equal(rollVars(c, D).level, 2);
});

test('a formula that cannot be rolled says why instead of rolling something else', () => {
  const v = rollVars(withStats(), D);
  assert.match(parseRolls('1d20+@{Tear}', v)[0].error, /No attribute called “Tear”/);
  assert.ok(parseRolls('1d20+banana', v)[0].error);
  assert.ok(parseRolls('@{str}*2', v)[0].error, 'no multiplying');
  assert.ok(parseRolls('500d6', v)[0].error, 'more dice than the roller takes');
  assert.equal(parseRolls('Hit: 1d20; Oops: x', v)[0].expr, '1d20', 'one bad formula does not spoil the others');
});
