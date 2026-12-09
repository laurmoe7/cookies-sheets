// Animal companion archetypes. Expected values are worked out by hand from the archetypes and the companion table.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { computeCompanion, newCompanion } from '../web/js/companions.js';
import { COMPANION_ARCHETYPES, addMove, addLandSpeed } from '../web/js/comparchetypes.js';

const data = JSON.parse(readFileSync(new URL('../data/companions.json', import.meta.url), 'utf-8'));
const comp = (species, archetype, extra = {}) => ({ ...newCompanion('animal', data), species, archetype, ...extra });
const at = (c, level) => computeCompanion(c, { Druid: level }, data);
const STANDARD = ['share spells', 'evasion', 'devotion', 'multiattack', 'improved evasion'];

test('archetype list: 21 archetypes, each replacing only standard abilities', () => {
  assert.equal(COMPANION_ARCHETYPES.length, 21);
  for (const a of COMPANION_ARCHETYPES) {
    const all = a.features.flatMap(x => x.replaces);
    assert.ok(all.every(r => STANDARD.includes(r)), a.name);
    assert.equal(new Set(all).size, all.length, `${a.name} replaces nothing twice`);
  }
});

test('no archetype: the companion is unchanged', () => {
  const s = at(comp('Wolf', ''), 9);
  assert.equal(s.archetype, null);
  assert.ok(s.specials.includes('Multiattack') && s.specials.includes('Share spells'));
  assert.equal(s.speed, '50 ft.');
});

test('ambusher: gives up share spells, evasion and devotion; +2 initiative at 6th', () => {
  const s = at(comp('Wolf', 'Ambusher'), 6);
  assert.deepEqual(s.specials, ['Link'], 'evasion (3rd) and devotion (6th) are replaced by cunning ambusher, share spells by camouflage');
  assert.equal(s.init, 5, 'Dex 15 + 2 (6th-level Str/Dex) = 17 → +3, +2 racial');
  assert.equal(at(comp('Wolf', 'Ambusher'), 5).init, 3, 'Dex 15 + 1 = 16 → +3, no racial bonus before 6th');
});

test('aberrant: darkvision, two more class skills, no +2 natural armor at 9th', () => {
  const s = at(comp('Wolf', 'Aberrant'), 9);
  assert.equal(s.natural, 8, 'wolf 2 + 2 (Large at 7th) + 6 (9th-level table) − 2 (fluid bones)');
  assert.ok(/darkvision 60 ft\./.test(s.qualities));
  assert.ok(s.classSkills.includes('Escape Artist') && s.classSkills.includes('Intimidate'));
  assert.ok(s.specials.includes('Evasion'), 'evasion is not replaced');
  assert.ok(!s.specials.some(x => /multiattack|devotion|share/i.test(x)));
  assert.equal(at(comp('Wolf', 'Aberrant'), 8).natural, 8, 'wolf 2 + 2 + 4: nothing lost before 9th');
});

test('daredevil: half its Hit Dice on Acrobatics, Mobility at 6th', () => {
  const s = at(comp('Wolf', 'Daredevil'), 6);
  assert.equal(s.untrained.find(k => k.name === 'Acrobatics').total, 6, 'Dex +3, +3 competence (6 HD / 2)');
  assert.equal(s.bonusFeats, 'Mobility');
  assert.equal(at(comp('Wolf', 'Daredevil', { feats: [{ name: 'Mobility' }] }), 6).bonusFeats, 'Spring Attack');
  const ranked = at(comp('Wolf', 'Daredevil', { skills: { Acrobatics: 1 } }), 6);
  assert.equal(ranked.skills.find(k => k.name === 'Acrobatics').total, 10, '1 rank + 3 class skill + 3 Dex + 3 competence');
});

test('draconic: energy resistance and a breath weapon from its Hit Dice and Con', () => {
  const s = at(comp('Wolf', 'Draconic', { archChoice: 'Fire' }), 9);
  assert.ok(s.qualities.includes('resist fire 10'), '10 from 6th level');
  assert.ok(s.qualities.includes('immune to paralysis and sleep'));
  assert.ok(s.specialAttacks.includes('8d6 fire'), '1d6 per Hit Die, 8 HD at 9th');
  assert.ok(s.specialAttacks.includes('DC 18'), '10 + 4 (half of 8 HD) + 4 (Con 15 + 4 Large = 19)');
  assert.ok(s.specialAttacks.includes('1/day'));
  assert.ok(at(comp('Wolf', 'Draconic', { archChoice: 'Fire' }), 15).qualities.includes('resist fire 20'));
  assert.ok(at(comp('Wolf', 'Draconic', { archChoice: 'Fire' }), 3).qualities.includes('resist fire 5'));
  assert.deepEqual(at(comp('Wolf', 'Draconic'), 3).archetype.warnings, ['Choose its energy.']);
});

test('feytouched: stays small and gains +2 Str, Dex and Con instead of advancing', () => {
  const s = at(comp('Dog', 'Feytouched'), 4);
  assert.equal(s.size, 'Small');
  assert.deepEqual([s.abilities.str, s.abilities.dex, s.abilities.con], [16, 20, 17], 'Str 13 + 2 + 1, Dex 17 + 2 + 1, Con 15 + 2 (4th-level table: +1 Str/Dex)');
  assert.ok(s.qualities.includes('DR 1/cold iron'));
  assert.ok(at(comp('Dog', 'Feytouched'), 9).qualities.includes('DR 3/cold iron'), '1 + (9 − 3) / 3');
  assert.equal(at(comp('Dog', 'Feytouched'), 3).abilities.con, 15, 'nothing before the dog would advance at 4th');
  assert.equal(s.archetype.warnings.length, 0);
  assert.equal(at(comp('Wolf', 'Feytouched'), 1).archetype.warnings.length, 1, 'a wolf starts Medium');
});

test('precocious: Int, Wis and Cha instead of advancing, and twice the bonus tricks from 3rd', () => {
  const s = at(comp('Wolf', 'Precocious'), 7);
  assert.equal(s.size, 'Medium');
  assert.deepEqual([s.abilities.str, s.abilities.int, s.abilities.wis, s.abilities.cha], [15, 4, 16, 10], 'Str 13 + 2 (table), Int 2 + 2, Wis 12 + 4, Cha 6 + 4');
  assert.equal(s.bonusTricks, 6, '3 at 7th level, doubled');
  assert.equal(at(comp('Wolf', 'Precocious'), 2).bonusTricks, 1, 'not yet at 2nd');
  const mind = lv => at(comp('Wolf', 'Precocious'), lv).archetype.features.find(x => x.name === 'Perspicacious mind');
  assert.deepEqual([mind(6).level, mind(6).gained, mind(7).gained], [7, false, true], 'a wolf advances at 7th, so that is when it comes');
  assert.ok(!s.specials.includes('Evasion') && s.specials.includes('Devotion'));
});

test('charger: half the bonus tricks, and barding training', () => {
  const chainmail = { name: 'Chainmail barding', bonus: 6, maxDex: 2, acp: -5, category: 'medium', weight: 80, equipped: true };
  const plain = at(comp('Horse', '', { barding: chainmail }), 3);
  assert.equal(plain.speed, '35 ft.', 'medium barding slows 50 ft. to 35 ft.');
  const s = at(comp('Horse', 'Charger', { barding: chainmail }), 3);
  assert.equal(s.bonusTricks, 1, '2 at 3rd level, halved');
  assert.equal(s.speed, '50 ft.');
  assert.equal(s.gear.barding.acp, -4, '−5 + 1');
  assert.equal(s.gear.barding.maxDex, 3, '2 + 1');
  assert.equal(at(comp('Horse', 'Charger', { barding: chainmail }), 9).gear.barding.acp, -3, 'one more at 9th');
  const plate = { ...chainmail, name: 'Full plate barding', bonus: 9, maxDex: 1, acp: -6, category: 'heavy' };
  assert.equal(at(comp('Horse', 'Charger', { barding: plate }), 8).speed, '35 ft.', 'heavy barding still slows it before 9th');
  assert.equal(at(comp('Horse', 'Charger', { barding: plate }), 9).speed, '50 ft.');
});

test('undead companion: no Constitution, Charisma 12 for hit points and Fortitude', () => {
  const s = at(comp('Wolf', 'Undead Companion'), 1);
  assert.equal(s.abilities.con, null);
  assert.equal(s.abilities.cha, 12);
  assert.equal(s.hp, 11, '2d8 average 9, +1 Cha × 2 HD');
  assert.equal(s.saves.fort, 4, 'base 3 + 1 Cha');
  assert.ok(s.qualities.includes('darkvision 60 ft.') && s.qualities.includes('undead traits'));
});

test('unexpected intellectual: vermin only, Intelligence 2', () => {
  const s = at(comp('Ant, Giant', 'Unexpected Intellectual'), 1);
  assert.equal(s.abilities.int, 2);
  assert.equal(s.archetype.warnings.length, 0);
  assert.equal(at(comp('Wolf', 'Unexpected Intellectual'), 1).archetype.warnings.length, 1);
});

test('racer: 10 ft. faster without barding', () => {
  assert.equal(at(comp('Wolf', 'Racer'), 1).speed, '60 ft.');
  const leather = { name: 'Leather barding', bonus: 2, maxDex: 6, acp: 0, category: 'light', weight: 15, equipped: true };
  assert.equal(at(comp('Wolf', 'Racer', { barding: leather }), 1).speed, '50 ft.');
});

test('apex species: its terrain decides what it gains', () => {
  const jungle = at(comp('Wolf', 'Apex Species', { archChoice: 'Jungle' }), 9);
  assert.equal(jungle.speed, '50 ft., climb 25 ft.', 'a new climb speed is half the land speed');
  assert.equal(jungle.cmd, 28, '10 + BAB 6 + Str 24 (+7) + Dex 16 (+3) + 1 Large + 1 dodge');
  assert.equal(jungle.archetype.features.find(x => x.name === 'Favored terrain').now, '+2', '+1 at 3rd, +2 at 8th');
  assert.equal(at(comp('Wolf', 'Apex Species', { archChoice: 'Plains' }), 9).speed, '60 ft.');
  assert.ok(at(comp('Wolf', 'Apex Species', { archChoice: 'Cold' }), 6).qualities.includes('resist cold 5'));
  assert.ok(at(comp('Wolf', 'Apex Species', { archChoice: 'Cold' }), 15).qualities.includes('resist cold 15'));
  assert.equal(at(comp('Wolf', 'Apex Species', { archChoice: 'Forest' }), 9).bonusFeats, 'Skill Focus (Stealth)');
});

test('elemental: earth damage reduction grows with level; tracker needs scent', () => {
  assert.ok(at(comp('Wolf', 'Elemental', { archChoice: 'Earth' }), 8).qualities.includes('DR 3/adamantine'), '1 + 8 / 4');
  assert.equal(at(comp('Wolf', 'Tracker'), 1).archetype.warnings.length, 0);
  assert.equal(at(comp('Bird (Eagle/Hawk/Owl)', 'Tracker'), 1).archetype.warnings.length, 1);
  assert.ok(at(comp('Wolf', 'Tracker'), 1).classSkills.includes('Survival'));
});

test('speed lines: a new way of moving, or 10 ft. more of one it has', () => {
  assert.equal(addMove('30 ft., swim 20 ft.', { mode: 'swim', feet: 20 }), '30 ft., swim 30 ft.');
  assert.equal(addMove('40 ft.', { mode: 'fly', feet: 20, note: 'good' }), '40 ft., fly 20 ft. (good)');
  assert.equal(addMove('10 ft., fly 80 ft. (average)', { mode: 'fly', feet: 20, note: 'good', better: true }), '10 ft., fly 80 ft. (average)');
  assert.equal(addMove('30 ft.', { mode: 'burrow' }), '30 ft., burrow 15 ft.');
  assert.equal(addLandSpeed('swim 60 ft.', 10), 'swim 60 ft.');
});
