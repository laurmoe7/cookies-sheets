// The player's own pages (Custom tab): uses a day, rest, old or damaged saves, and the sheet search.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KINDS, kindOf, itemsWeight, moveEntry, blankPage, blankEntry, blankStat, usesMax, usesLeft, spendUse, pageName, restCustomPages, hasMax, stepStat, rollVars, parseRolls, arithmetic, customEffects, pinnedStats, copyEntry, exportPage, importPage, PAGE_TEMPLATES } from '../web/js/custompages.js';
import { newCharacter, migrate } from '../web/js/model.js';
import { fullRest } from '../web/js/rest.js';
import { buildIndex, searchIndex } from '../web/js/searchindex.js';
import { make, calc } from './helpers.mjs';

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
    { name: '5', text: '', entries: [{ kind: 'ability', name: 'Dread', tag: '', notes: '', roll: '', perDay: '', used: 0, rest: true, qty: 1, weight: '', value: '', level: '', effects: [], on: true }], stats: [] },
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
    [{ label: 'Attack', expr: '1d20+13' }, { label: 'Damage', expr: '2d6+4' }], 'bab 6 + Str 4 + tier 3 = 13');
  assert.deepEqual(parseRolls('@{mythic  tier}d6 + @{Power|max}', v), [{ label: '', expr: '3d6+9' }], 'names ignore case and spacing; an attribute can be the number of dice');
  assert.deepEqual(parseRolls('d20+@{dex}', v), [{ label: '', expr: '1d20-1' }], 'a negative modifier: +-1 is -1');
  assert.deepEqual(parseRolls('d20-@{dex}', v), [{ label: '', expr: '1d20+1' }], 'minus a negative adds');
  assert.deepEqual(parseRolls('5+1d6', v), [{ label: '', expr: '1d6+5' }], 'a leading number keeps its place in the total');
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
  assert.ok(parseRolls('2*1d6', v)[0].error, 'dice cannot be multiplied');
  assert.ok(parseRolls('1d20+(2', v)[0].error, 'a bracket left open');
  assert.ok(parseRolls('1d20+1/0', v)[0].error, 'dividing by nothing');
  assert.ok(parseRolls('500d6', v)[0].error, 'more dice than the roller takes');
  assert.equal(parseRolls('Hit: 1d20; Oops: x', v)[0].expr, '1d20', 'one bad formula does not spoil the others');
});

test('formulas do arithmetic: multiply, divide, brackets and floor, each term rounded down', () => {
  const v = rollVars(withStats(), D);
  assert.equal(arithmetic('2+3*4'), 14, 'times before plus');
  assert.equal(arithmetic('(2+3)*4'), 20);
  assert.equal(arithmetic('max(1, floor(9/2)) - min(2, 7)'), 2, 'max(1, 4) - 2');
  assert.throws(() => arithmetic('2+banana'));
  assert.deepEqual(parseRolls('1d20 + @{level}/2 + @{str}*2', v), [{ label: '', expr: '1d20+12' }], 'level 9 / 2 = 4 (rounded down), Str 4 x 2 = 8');
  assert.deepEqual(parseRolls('(@{level}/2)d6 + @{Mythic Tier}', v), [{ label: '', expr: '4d6+3' }], '9 / 2 = 4 dice, tier 3');
  assert.deepEqual(parseRolls('1d8 + 1/2 + 1/2', v), [{ label: '', expr: '1d8' }], 'each half rounds down to 0 on its own');
  assert.deepEqual(parseRolls('2d6 - 1d4 - @{level}/2', v), [{ label: '', expr: '2d6-1d4-4' }]);
  assert.deepEqual(parseRolls('1d20+max(@{str}, @{dex})', v), [{ label: '', expr: '1d20+4' }], 'the better of Str +4 and Dex -1');
  assert.deepEqual(parseRolls('@{str}*2', v), [{ label: '', expr: '+8' }], 'no dice at all: a plain number');
});

test('formulas can name saves, AC, skills and the other sheet numbers', () => {
  const d = { ...D, saves: { fort: { total: 7 }, ref: { total: 3 }, will: { total: 5 } }, ac: { total: 19, touch: 11, flat: 18 }, init: 2, cmb: 10, cmd: 21,
    hp: { max: 67 }, speed: 30, skills: { Stealth: { total: 12 }, 'Knowledge (arcana)': { total: 6 } } };
  d.abilities.str.score = 18;
  const v = rollVars(newCharacter(), d);
  assert.deepEqual([v.fort, v.ref, v.will, v.ac, v.touch, v.flat, v.init, v.cmb, v.cmd, v.hp, v.speed, v.stealth, v['knowledge (arcana)'], v['str score']],
    [7, 3, 5, 19, 11, 18, 2, 10, 21, 67, 30, 12, 6, 18]);
  assert.deepEqual(parseRolls('Sneak: 1d20+@{Stealth}+@{Knowledge (Arcana)}', v), [{ label: 'Sneak', expr: '1d20+18' }], '12 + 6');
});

test('boxes have a kind; one saved before kinds, or with an unknown kind, is an ability', () => {
  assert.deepEqual(KINDS.map(k => k.key), ['ability', 'item', 'spell', 'feat', 'note']);
  assert.equal(kindOf({ name: 'old' }).key, 'ability');
  assert.equal(kindOf({ kind: 'vehicle' }).key, 'ability');
  assert.equal(blankEntry('vehicle').kind, 'ability');
  const c = newCharacter();
  c.customPages = [{ name: 'Gear', entries: [{ name: 'old' }, { kind: 'item', name: 'Rod' }, { kind: 'vehicle', name: 'Cart' }] }];
  migrate(c);
  assert.deepEqual(c.customPages[0].entries.map(e => [e.kind, e.rest, e.qty]), [['ability', true, 1], ['item', false, 1], ['ability', true, 1]]);
});

test('an item\'s charges stay spent over a rest unless they are per day', () => {
  const c = newCharacter();
  c.customPages = [{ ...blankPage('Relics'), entries: [
    { ...blankEntry('item'), name: 'Wand of sparks', perDay: 50, used: 12 },
    { ...blankEntry('item'), name: 'Sun amulet', perDay: 3, used: 3, rest: true },
    { ...blankEntry('spell'), name: 'Star Bolt', perDay: 2, used: 1 }] }];
  assert.equal(restCustomPages(c), 2, 'the amulet (ticked a day) and the spell; not the wand');
  assert.deepEqual(c.customPages[0].entries.map(e => e.used), [12, 0, 0]);
});

test('a page\'s items weigh their weight times how many there are', () => {
  const p = { ...blankPage('Relics'), entries: [
    { ...blankEntry('item'), qty: 3, weight: 0.5 }, { ...blankEntry('item'), qty: 1, weight: 4 }, { ...blankEntry('item'), qty: 2, weight: '' },
    { ...blankEntry('ability'), qty: 1, weight: 100 }] };
  assert.equal(itemsWeight(p), 5.5, '3 x 0.5 + 1 x 4; no weight counts as 0, and an ability is not an item');
});

test('moving a box puts it where the other one is, and the ones between shift over', () => {
  assert.deepEqual(moveEntry(['a', 'b', 'c', 'd'], 0, 2), ['b', 'c', 'a', 'd'], 'forward: a lands after c');
  assert.deepEqual(moveEntry(['a', 'b', 'c', 'd'], 3, 1), ['a', 'd', 'b', 'c'], 'back: d lands before b');
  assert.deepEqual(moveEntry(['a', 'b'], 1, 1), ['a', 'b']);
  assert.deepEqual(moveEntry(['a', 'b'], 0, 5), ['a', 'b'], 'a place that is not there changes nothing');
});

test('a box’s bonuses count on the sheet while it is switched on', () => {
  const boon = { ...blankEntry('ability'), name: 'Blessing of the Dawn', effects: [{ target: 'ac', value: 2, type: 'deflection' }, { target: 'will', value: 1, type: 'luck' }] };
  const c = make({ customPages: [{ ...blankPage('Boons'), entries: [boon] }] });
  let d = calc(c);
  assert.equal(d.ac.total, 12, '10 + 2 deflection (a human with Dex 10 and no armor)');
  assert.equal(d.ac.touch, 12, 'deflection counts against touch attacks');
  assert.equal(d.saves.will.total, 1, 'no levels, Wis 10: 0 + 1 luck');
  boon.on = false;
  d = calc(c);
  assert.deepEqual([d.ac.total, d.saves.will.total], [10, 0], 'switched off: nothing');
});

test('a box’s deflection bonus does not stack with a ring’s: the better one counts', () => {
  const boon = { ...blankEntry('item'), name: 'Aegis charm', effects: [{ target: 'ac', value: 2, type: 'deflection' }] };
  const c = make({ customPages: [{ ...blankPage('Relics'), entries: [boon] }],
    modifiers: [{ name: 'Shield of Faith', active: true, effects: [{ target: 'ac', value: 3, type: 'deflection' }] }] });
  assert.equal(calc(c).ac.total, 13, '10 + the better deflection bonus (3), not 10 + 2 + 3');
});

test('notes give no bonuses, and customEffects names where each comes from', () => {
  const c = newCharacter();
  c.customPages = [{ ...blankPage('x'), entries: [
    { ...blankEntry('note'), name: 'Rule', effects: [{ target: 'ac', value: 9, type: 'untyped' }] },
    { ...blankEntry('feat'), name: '', effects: [{ target: 'init', value: 2 }] }] }];
  assert.deepEqual(customEffects(c), [{ source: 'Feat or trait', target: 'init', value: 2, type: 'untyped', scale: false }]);
});

test('pinned attributes are listed for the Overview with their page', () => {
  const c = newCharacter();
  c.customPages = [{ ...blankPage('Mythic'), stats: [{ ...blankStat(), name: 'Tier', cur: 2 }, { ...blankStat(), name: 'Power', cur: 3, max: 7, pin: true }] },
    { ...blankPage(''), stats: [{ ...blankStat(), name: 'Hero points', cur: 1, max: 3, pin: true }] }];
  assert.deepEqual(pinnedStats(c).map(x => [x.stat.name, x.page, x.pi, x.si]), [['Power', 'Mythic', 0, 1], ['Hero points', 'Page 2', 1, 0]]);
});

test('a copy of a box is the same thing, unspent, and its own object', () => {
  const e = { ...blankEntry('item'), name: 'Wand', perDay: 50, used: 12, effects: [{ target: 'ac', value: 1, type: 'untyped' }] };
  const copy = copyEntry(e);
  assert.deepEqual([copy.name, copy.used, copy.perDay, copy.kind], ['Wand (copy)', 0, 50, 'item']);
  copy.effects[0].value = 5;
  assert.equal(e.effects[0].value, 1, 'changing the copy leaves the original alone');
});

test('a shared page comes back the same with nothing spent, and a file that is not one is refused', () => {
  const p = { ...blankPage('Mythic'), text: 'rules', stats: [{ ...blankStat(), name: 'Tier', cur: 3 }], entries: [{ ...blankEntry('ability'), name: 'Surge', roll: '1d6', perDay: 3, used: 2 }] };
  const back = importPage(JSON.parse(JSON.stringify(exportPage(p))));
  assert.deepEqual(back, { ...p, entries: [{ ...p.entries[0], used: 0 }] });
  assert.equal(p.entries[0].used, 2, 'sharing does not touch your own page');
  assert.throws(() => importPage({ name: 'A character', levelUps: [] }), /not a custom page file/);
  assert.throws(() => importPage(null), /not a custom page file/);
  const odd = importPage({ format: 'cookies-sheets-page', version: 1, page: { name: 7, entries: 'x', stats: [null, { name: 'A' }] } });
  assert.deepEqual([odd.name, odd.entries, odd.stats.length], ['7', [], 1], 'a damaged file is tidied, not trusted');
});

test('every ready-made page is a whole page, new each time, and its rolls can be rolled', () => {
  assert.equal(PAGE_TEMPLATES[0].key, 'blank');
  for (const t of PAGE_TEMPLATES) {
    const p = t.make();
    assert.notEqual(t.make(), p, `${t.name}: a new page each time`);
    const tidy = importPage(exportPage(p));
    assert.deepEqual(tidy, p, `${t.name}: nothing missing from the page`);
    const c = newCharacter(); c.customPages = [p];
    for (const e of p.entries) for (const r of parseRolls(e.roll, rollVars(c, {}))) assert.ok(r.expr, `${t.name}: ${e.name} rolls`);
  }
  const mythic = PAGE_TEMPLATES.find(t => t.key === 'mythic').make();
  assert.deepEqual(mythic.stats.map(x => [x.name, x.cur, x.max]), [['Mythic tier', 1, ''], ['Mythic power', 5, 5]], 'tier 1: 3 + 2 x 1 = 5 mythic power');
  const hero = PAGE_TEMPLATES.find(t => t.key === 'hero').make();
  assert.deepEqual([hero.stats[0].cur, hero.stats[0].max], [1, 3], 'start with 1 hero point, 3 at most');
});
