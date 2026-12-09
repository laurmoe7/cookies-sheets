// Derives every computed number on the sheet from the stored character.
import {
  ABILITIES, BUFF_PRESETS, SKILL_BY_NAME, SIZES, RACES, STACKING_TYPES, NON_TOUCH_AC, CMD_AC_TYPES, carryingCapacity, XP_TRACKS,
} from './data.js';
import { skillKey } from './model.js';
import { archetypesOf } from './features.js';
import { weaponFx, parseCrit, doubleThreat, critLabel, multiplyDice } from './weaponfx.js';
import { armorFx, wornFx } from './armorfx.js';
import { wornEffects } from './itemfx.js';
import { customEffects } from './custompages.js';
import { autoEffects } from './autofx.js';
import { canFinesse } from './equipment.js';
import { featChoice, featsForAttack, stepDice } from './featchoice.js';

const SKILL_FEATS = {
  acrobatic: ['Acrobatics', 'Fly'], alertness: ['Perception', 'Sense Motive'], 'animal affinity': ['Handle Animal', 'Ride'],
  athletic: ['Climb', 'Swim'], deceitful: ['Bluff', 'Disguise'], 'deft hands': ['Disable Device', 'Sleight of Hand'],
  'magical aptitude': ['Spellcraft', 'Use Magic Device'], persuasive: ['Diplomacy', 'Intimidate'],
  'self-sufficient': ['Heal', 'Survival'], stealthy: ['Escape Artist', 'Stealth'],
};
// The skill a Skill Focus feat names: its "for" box, or the text in brackets after the name
const skillOfFeat = f => featChoice(f).replace(/\s*\(.*/, '');
const singular = s => s.replace(/\+\d+\s*/g, ' ').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim().replace(/s\b/g, '');
/** True when a weapon on the sheet is the one a Weapon Focus-style feat names ("longsword" matches "Longsword +1"; "bow" does not match "Crossbow"). */
const weaponIs = (w, choice) => {
  const want = singular(choice);
  if (!want) return false;
  return [w.name, w.tpl].some(n => { const h = ' ' + singular(String(n || '').toLowerCase()) + ' '; return h.includes(' ' + want + ' ') || (want.includes(' ') && h.trim() === want); });
};

export const mod = score => Math.floor((score - 10) / 2);
export const sign = n => (n == null || isNaN(n) ? '—' : (n >= 0 ? '+' : '') + n);
export const num = v => { const n = parseFloat(v); return isNaN(n) ? 0 : n; };

export function bonusSpells(abilityMod, spellLevel) {
  if (spellLevel === 0 || abilityMod < spellLevel) return 0;
  return 1 + Math.floor((abilityMod - spellLevel) / 4);
}

export function evalExpr(v, vars) {
  if (typeof v === 'number') return v;
  const s = String(v ?? '').trim();
  if (!s) return 0;
  if (/^[-+]?\d+(\.\d+)?$/.test(s)) return parseFloat(s);
  if (!/^[\d\s+\-*/().,a-z]+$/i.test(s)) return 0;
  const names = s.match(/[a-z]+/gi) || [];
  const allowed = new Set(['bab', 'lvl', 'floor', 'ceil', 'min', 'max']);
  if (names.some(n => !allowed.has(n))) return 0;
  try {
    // eslint-disable-next-line no-new-func
    const r = Function('bab', 'lvl', 'floor', 'ceil', 'min', 'max', `return (${s});`)(
      vars.bab, vars.lvl, Math.floor, Math.ceil, Math.min, Math.max);
    return isFinite(r) ? Math.trunc(r) : 0;
  } catch { return 0; }
}

/** Combine bonuses using Pathfinder stacking rules. Returns {total, byType}. */
export function stack(list) {
  const byType = {};
  const groups = {};
  for (const m of list) {
    if (!m.value) continue;
    (groups[m.type || 'untyped'] ||= []).push(m.value);
  }
  let total = 0;
  for (const [type, vals] of Object.entries(groups)) {
    let t;
    if (STACKING_TYPES.has(type)) t = vals.reduce((a, b) => a + b, 0);
    else {
      const pos = vals.filter(v => v > 0);
      t = (pos.length ? Math.max(...pos) : 0) + vals.filter(v => v < 0).reduce((a, b) => a + b, 0);
    }
    byType[type] = t;
    total += t;
  }
  return { total, byType };
}

/**
 * The bonuses that actually count in stack(list), one entry per bonus: [{label, value}]. The label is the buff's name and its bonus type, so a
 * roll's hover text can say where each + or - comes from. Bonuses that did not count (a lower bonus of a type that does not stack) are left out.
 */
export function stackParts(list) {
  const groups = {};
  for (const m of list) {
    if (!m.value) continue;
    (groups[m.type || 'untyped'] ||= []).push(m);
  }
  const out = [];
  for (const [type, items] of Object.entries(groups)) {
    const label = m => (m.source || 'Bonus') + (type === 'untyped' ? '' : ' (' + type + ')');
    if (STACKING_TYPES.has(type)) { for (const m of items) out.push({ label: label(m), value: m.value, buff: true }); continue; }
    const pos = items.filter(m => m.value > 0);
    if (pos.length) {
      const best = pos.reduce((a, b) => (b.value > a.value ? b : a));
      out.push({ label: label(best), value: best.value, buff: true });
      // Active but not counted (same type, a better one wins): listed with value 0 so the parts still add up, and `was` for the roll window to show greyed.
      for (const m of pos) if (m !== best) out.push({ label: label(m), value: 0, was: m.value, buff: true, ignored: true });
    }
    for (const m of items.filter(m => m.value < 0)) out.push({ label: label(m), value: m.value, buff: true });
  }
  return out;
}
/** Flattens parts (single entries and lists) and drops the zeros. */
const parts = (...xs) => xs.flat().filter(p => p && (p.value || p.ignored));
const ABIL_SHORT = { str: 'Str', dex: 'Dex', con: 'Con', int: 'Int', wis: 'Wis', cha: 'Cha' };

const SPEED_REDUCED = { 5: 5, 10: 5, 15: 10, 20: 15, 25: 20, 30: 20, 35: 25, 40: 30, 45: 30, 50: 35, 60: 40, 70: 50, 80: 55, 90: 60, 100: 70, 110: 75, 120: 80 };
const reduceSpeed = s => SPEED_REDUCED[s] ?? Math.round(s * 2 / 3 / 5) * 5;

export function raceInfo(c) {
  if (c.race === 'Custom') {
    const cr = c.customRace || {};
    return { name: cr.name || 'Custom', mods: cr.mods || {}, size: cr.size || 'Medium', speed: num(cr.speed) || 30 };
  }
  const r = RACES[c.race] || RACES.Human;
  const mods = { ...(r.mods || {}) };
  if (r.flex && c.raceChoice) mods[c.raceChoice] = (mods[c.raceChoice] || 0) + 2;
  return { ...r, name: c.race, mods };
}

export function classLevels(c) {
  const out = {};
  for (const lu of c.levelUps) out[lu.cls] = (out[lu.cls] || 0) + 1;
  return out;
}

/** The levels that count for each class's spellcasting: its own levels plus the prestige class levels that advance it ({cls: n}). A prestige level records the classes it advances in `advances`.
 * A level that advances another class does not count for its own class's spells as well (a unicorn charger whose levels count as paladin levels casts as a paladin, not as both). */
export function casterLevels(c) {
  const out = classLevels(c);
  for (const lu of c.levelUps) {
    const adv = (lu.advances || []).filter(b => out[b] && b !== lu.cls);
    for (const b of adv) out[b]++;
    if (adv.length) out[lu.cls]--;
  }
  return out;
}

/** The base spellcasting classes a prestige level's "+1 level of existing ... class" can advance: kind is 'arcane', 'divine', 'any' or a class name. */
export function advanceable(kind, levels, classesByName) {
  return Object.keys(levels).filter(cls => {
    const cast = classesByName[cls]?.casting;
    if (!cast || classesByName[cls].prestige) return false;
    return kind === 'any' || cls === kind || cast.tradition === kind;
  });
}

/** Prestige classes with spells of their own whose levels may instead count for a base class's spells (a unicorn charger's paladin levels):
 * [{cls, options: ['Paladin'], current: 'Paladin' | '' | 'mixed'}]. */
export function castAsChoices(c, classesByName) {
  const levels = classLevels(c), out = [];
  for (const cls of Object.keys(levels)) {
    const def = classesByName[cls];
    if (!def?.prestige || !def.casting) continue;
    const kind = def.levels.find(l => l.advances?.length)?.advances[0];
    const options = kind ? advanceable(kind, levels, classesByName) : [];
    if (!options.length) continue;
    const picks = new Set(c.levelUps.filter(l => l.cls === cls).map(l => l.advances?.[0] || ''));
    out.push({ cls, options, current: picks.size > 1 ? 'mixed' : [...picks][0] });
  }
  return out;
}

/** Make every level of prestige class `cls` count for `target`'s spells ('' = cast on its own). Spells in the prestige class's book move to the target's book (none twice). */
export function setCastAs(c, cls, target) {
  for (const lu of c.levelUps) if (lu.cls === cls) { if (target) lu.advances = [target]; else delete lu.advances; }
  const from = c.spellbooks?.[cls];
  if (!target || !from?.spells?.length) return;
  const to = (c.spellbooks[target] ||= { spells: [], used: Array(10).fill(0), extraSlot: false });
  const has = new Set(to.spells.map(s => `${s.level}|${(s.name || '').toLowerCase()}`));
  for (const s of from.spells) if (!has.has(`${s.level}|${(s.name || '').toLowerCase()}`)) to.spells.push({ ...s, prepared: 0, cast: 0 });
  from.spells = [];
}

export function classSkillSet(c, classesByName) {
  const set = new Set();
  for (const cls of Object.keys(classLevels(c))) {
    const own = new Set(classesByName[cls]?.class_skills || []);
    for (const a of archetypesOf(c, cls)) {
      for (const sk of a.classSkills?.remove || []) own.delete(sk);
      for (const sk of a.classSkills?.add || []) own.add(sk);
    }
    for (const sk of own) set.add(sk);
  }
  return set;
}

/** `opts.noAuto` leaves out what feats, traits and the race add by themselves (the importer uses it to see how much of an old sheet's Misc boxes they now cover). */
export function compute(c, classesByName, opts = {}) {
  const d = { abilities: {}, saves: {}, skills: {}, weapons: [], spellcasting: {}, warnings: [] };
  const bd = d.bd = {}; // where each rolled number comes from: {'saves.fort.total': [{label, value}]}, shown when hovering a roll
  const race = raceInfo(c);
  const size = race.size || 'Medium';
  const sz = SIZES[size] || SIZES.Medium;
  const lvl = c.levelUps.length;
  const levels = classLevels(c);
  const castLevels = casterLevels(c);
  d.level = lvl;
  d.classLevels = levels;
  d.casterLevels = castLevels;
  d.race = race;
  d.size = size;

  // ---- class base values ----
  let bab = 0;
  const baseSave = { fort: 0, ref: 0, will: 0 };
  for (const [cls, n] of Object.entries(levels)) {
    const table = classesByName[cls]?.levels || [];
    const row = table[Math.min(n, table.length) - 1]; // a prestige class has 10 levels
    if (!row) continue;
    bab += row.bab;
    (bd.bab ||= []).push({ label: `${cls} ${n}`, value: row.bab });
    for (const s of ['fort', 'ref', 'will']) baseSave[s] += row[s];
  }
  d.bab = bab;
  const vars = { bab, lvl };

  // ---- modifiers ----
  const mods = {};
  const add = (target, value, type, source, scale) => (mods[target] ||= []).push({ value: evalExpr(value, vars), type, source, scale });
  for (const m of c.modifiers || []) {
    if (!m.active) continue;
    for (const e of m.effects || []) add(e.target, e.value, e.type || 'untyped', m.name, !!e.scale);
  }
  for (const g of c.gear || []) for (const e of wornEffects(g)) add(e.target, e.value, e.type || 'untyped', g.name || 'Item', !!e.scale); // worn magic items
  for (const e of customEffects(c)) add(e.target, e.value, e.type, e.source, e.scale); // boxes on the player's own pages that are switched on (Custom tab)
  // Feats on the Feats list that give a flat bonus count by themselves. A buff of the same name that is switched on wins, so nothing is counted twice.
  const featName = f => (f.name || '').replace(/\s*\(.*$/, '').trim().toLowerCase();
  const auto = opts.noAuto ? { mods: [], skills: [], classSkills: new Set(), choices: [] } : autoEffects(c);
  d.traitChoices = auto.choices; // traits that let the player pick a class skill (the Skills tab asks)
  for (const m of auto.mods) add(m.target, m.value, m.type, m.source, false);
  const takenFeats = new Set(opts.noAuto ? [] : (c.feats || []).map(featName));
  const buffOn = new Set((c.modifiers || []).filter(m => m.active).map(m => (m.name || '').trim().toLowerCase()));
  for (const p of BUFF_PRESETS) {
    const key = p.name.toLowerCase();
    if (p.group === 'Feat' && takenFeats.has(key) && !buffOn.has(key)) for (const e of p.effects) add(e.target, e.value, e.type || 'untyped', p.name, false);
  }
  const listOf = (...targets) => targets.flatMap(t => mods[t] || []);

  // ---- ability scores ----
  const increases = {};
  for (const lu of c.levelUps) if (lu.abilityIncrease) increases[lu.abilityIncrease] = (increases[lu.abilityIncrease] || 0) + 1;
  for (const a of ABILITIES) {
    const ab = c.abilities[a];
    const list = [
      ...listOf(a),
      { value: num(ab.enh), type: 'enhancement', source: 'Enh box' }, { value: num(ab.misc), type: 'untyped', source: 'Misc box' }, { value: num(ab.temp), type: 'untyped', source: 'Temp' },
    ];
    const st = stack(list);
    const racial = race.mods[a] || 0;
    const score = num(ab.base) + racial + (increases[a] || 0) + st.total - num(ab.drain);
    const m = mod(score) - Math.floor(num(ab.damage) / 2);
    d.abilities[a] = { score, mod: m, racial, increase: increases[a] || 0, bonus: st.total, base: num(ab.base) };
    bd[`abilities.${a}.score`] = parts({ label: 'Base', value: num(ab.base) }, { label: 'Racial', value: racial }, { label: 'Level-up increases', value: increases[a] || 0 },
      stackParts(list), { label: 'Drain', value: -num(ab.drain) });
    bd[`abilities.${a}.mod`] = parts({ label: `${ABIL_SHORT[a]} score ${score}`, value: mod(score) }, { label: 'Ability damage', value: -Math.floor(num(ab.damage) / 2) });
  }
  const M = a => d.abilities[a].mod;

  // ---- encumbrance ----
  let weight = 0;
  const rowOf = new Map(c.weapons.filter(w => w.gearUid).map(w => [w.gearUid, w]));
  for (const g of c.gear) { // an inventory weapon weighs what its material makes it (a mithral sword half): the material is set on its attack row
    const row = g.uid && rowOf.get(g.uid);
    weight += num(g.weight) * (g.qty === '' || g.qty == null ? 1 : num(g.qty)) * (row ? weaponFx(row).weightMult : 1);
  }
  for (const a of c.armor) weight += num(a.weight) * armorFx(a).weightMult;
  const carried = new Set(c.gear.map(g => g.uid).filter(Boolean));
  for (const w of c.weapons) if (!carried.has(w.gearUid)) weight += num(w.weight) * weaponFx(w).weightMult; // a row linked to an inventory item weighs nothing more
  weight += (num(c.money.pp) + num(c.money.gp) + num(c.money.sp) + num(c.money.cp)) / 50;
  const cap = carryingCapacity(d.abilities.str.score, size);
  let load = 'light';
  if (c.noEncumbrance) load = 'light';
  else if (weight > cap.heavy) load = 'overloaded'; else if (weight > cap.medium) load = 'heavy'; else if (weight > cap.light) load = 'medium';
  d.encumbrance = { weight: Math.round(weight * 10) / 10, ...cap, load, off: !!c.noEncumbrance };
  const loadMaxDex = load === 'medium' ? 3 : load === 'heavy' || load === 'overloaded' ? 1 : Infinity;
  const loadAcp = load === 'medium' ? -3 : load === 'heavy' || load === 'overloaded' ? -6 : 0;

  // ---- armor ----
  const acList = listOf('ac');
  let armorAcp = 0, maxDex = Infinity, asf = 0, armorSlow = false;
  for (const a of c.armor) {
    if (!a.equipped) continue;
    const isShield = a.type === 'shield';
    acList.push({ value: num(a.bonus) + num(a.enh), type: isShield ? 'shield' : 'armor', source: a.name });
    const fx = armorFx(a); // masterwork, mithral and the like change the penalty, the Dex cap and the spell failure
    armorAcp -= Math.max(0, Math.abs(num(a.acp)) + fx.acpDelta);
    if (a.maxDex !== '' && a.maxDex != null && !isNaN(parseInt(a.maxDex))) maxDex = Math.min(maxDex, parseInt(a.maxDex) + fx.maxDexDelta);
    asf += num(a.asf) > 0 ? Math.max(0, num(a.asf) + fx.asfDelta) : 0;
    const cat = fx.lighter ? { heavy: 'medium', medium: 'light' }[a.category] || a.category : a.category; // mithral counts as one category lighter for speed
    if (!isShield && (cat === 'medium' || cat === 'heavy')) armorSlow = true;
  }
  d.armorFx = wornFx(c.armor);
  acList.push({ value: num(c.ac.natural), type: 'natural armor', source: 'Natural box' }, { value: num(c.ac.deflection), type: 'deflection', source: 'Deflect box' },
    { value: num(c.ac.dodge), type: 'dodge', source: 'Dodge box' }, { value: num(c.ac.misc), type: 'untyped', source: 'Untyped box' });
  const acp = Math.min(armorAcp, loadAcp);
  const effMaxDex = Math.min(maxDex, loadMaxDex);
  d.acp = acp; d.maxDex = effMaxDex === Infinity ? null : effMaxDex; d.asf = asf;

  const acSt = stack(acList);
  const dexToAc = Math.min(M('dex'), effMaxDex);
  const touchBonus = Object.entries(acSt.byType).filter(([t]) => !NON_TOUCH_AC.has(t)).reduce((s, [, v]) => s + v, 0);
  const dodge = acSt.byType.dodge || 0;
  // The *Misc boxes adjust only their own number (a feature that helps touch AC alone, say)
  const adj = { total: num(c.ac.totalMisc), touch: num(c.ac.touchMisc), flat: num(c.ac.flatMisc) };
  d.ac = {
    total: 10 + acSt.total + dexToAc + sz.ac + adj.total,
    touch: 10 + touchBonus + dexToAc + sz.ac + adj.touch,
    flat: 10 + acSt.total - Math.max(dodge, 0) + Math.min(dexToAc, 0) + sz.ac + adj.flat,
    dex: dexToAc, size: sz.ac, byType: acSt.byType, adj,
  };
  // What each AC is made of, after the base 10 (shown when hovering the number)
  const dexAc = { label: dexToAc < M('dex') ? `Dex modifier (capped at ${dexToAc})` : 'Dex modifier', value: dexToAc };
  const sizeAc = { label: `Size (${size})`, value: sz.ac };
  const dodgeBonus = m => m.type === 'dodge' && m.value > 0;
  bd['ac.total'] = parts(dexAc, sizeAc, stackParts(acList), { label: 'Misc (AC only)', value: adj.total });
  bd['ac.touch'] = parts(dexAc, sizeAc, stackParts(acList.filter(m => !NON_TOUCH_AC.has(m.type || 'untyped'))), { label: 'Misc (touch only)', value: adj.touch });
  bd['ac.flat'] = parts(dexToAc < 0 && dexAc, sizeAc, stackParts(acList.filter(m => !dodgeBonus(m))), { label: 'Misc (flat-footed only)', value: adj.flat });

  // ---- HP ----
  const fcbHp = c.levelUps.filter(l => l.fcb === 'hp').length;
  const hpSt = stack(listOf('hp'));
  // each level's die plus the Con modifier, never below 1 (a Con penalty cannot take a level to 0 or less)
  const fromLevels = c.levelUps.reduce((s, l) => s + Math.max(1, num(l.hp) + M('con')), 0), dice = c.levelUps.reduce((s, l) => s + num(l.hp), 0);
  d.hp = { max: fromLevels + fcbHp + hpSt.total + num(c.hp.misc), fcb: fcbHp };
  bd['hp.max'] = parts({ label: `Hit dice (${lvl} level${lvl === 1 ? '' : 's'})`, value: dice }, { label: 'Con modifier each level (at least 1 HP a level)', value: fromLevels - dice },
    { label: 'Favored class', value: fcbHp }, stackParts(listOf('hp')), { label: 'Max adj.', value: num(c.hp.misc) });
  // never above the maximum: when a Constitution buff ends the maximum drops, and what was stored for current HP can be higher than it
  d.hp.current = c.hp.current == null || c.hp.current === '' ? d.hp.max : Math.min(d.hp.max, num(c.hp.current));

  // ---- saves ----
  const saveAbility = { fort: 'con', ref: 'dex', will: 'wis' };
  for (const s of ['fort', 'ref', 'will']) {
    const st = stack(listOf('saves', s));
    d.saves[s] = { base: baseSave[s], ability: M(saveAbility[s]), misc: num(c.saveMisc[s]), bonus: st.total,
      total: baseSave[s] + M(saveAbility[s]) + num(c.saveMisc[s]) + st.total };
    bd[`saves.${s}.total`] = parts({ label: 'Base save (class levels)', value: baseSave[s] }, { label: ABIL_SHORT[saveAbility[s]] + ' modifier', value: M(saveAbility[s]) }, { label: 'Misc', value: num(c.saveMisc[s]) }, stackParts(listOf('saves', s)));
  }

  // ---- initiative / speed ----
  d.init = M('dex') + num(c.initMisc) + stack(listOf('init')).total;
  bd.init = parts({ label: 'Dex modifier', value: M('dex') }, { label: 'Misc', value: num(c.initMisc) }, stackParts(listOf('init')));
  let speed = race.speed || 30;
  const dwarfLike = c.race === 'Dwarf';
  if (!dwarfLike && (armorSlow || load === 'medium' || load === 'heavy')) speed = reduceSpeed(speed);
  d.speed = speed + num(c.speedMisc) + stack(listOf('speed')).total;
  bd.speed = parts({ label: `${race.name} base speed`, value: race.speed || 30 }, { label: armorSlow ? 'Medium or heavy armor' : `${load[0].toUpperCase() + load.slice(1)} load`, value: speed - (race.speed || 30) },
    { label: 'Misc', value: num(c.speedMisc) }, stackParts(listOf('speed')));

  // ---- attacks ----
  const meleeSt = stack(listOf('attack', 'melee'));
  const rangedSt = stack(listOf('attack', 'ranged'));
  // Damage bonuses flagged "scale" (Power Attack) are x1.5 two-handed and x0.5 off-hand.
  const meleeDmg = stack(listOf('damage', 'meleeDamage').filter(m => !m.scale));
  const meleeDmgScaled = stack(listOf('damage', 'meleeDamage').filter(m => m.scale));
  const rangedDmg = stack(listOf('damage', 'rangedDamage'));
  d.iteratives = [bab];
  d.extraAttacks = Math.min(1, Math.max(0, stack(listOf('extraAttack')).total)); // Haste: one more attack at the best bonus; it does not stack with itself
  if (d.extraAttacks) d.iteratives.push(bab);
  for (let b = bab - 5; b > 0; b -= 5) d.iteratives.push(b);
  d.melee = bab + M('str') + sz.ac + meleeSt.total;
  d.ranged = bab + M('dex') + sz.ac + rangedSt.total;
  bd.melee = parts({ label: 'Base attack bonus', value: bab }, { label: 'Str modifier', value: M('str') }, { label: `Size (${size})`, value: sz.ac }, stackParts(listOf('attack', 'melee')));
  bd.ranged = parts({ label: 'Base attack bonus', value: bab }, { label: 'Dex modifier', value: M('dex') }, { label: `Size (${size})`, value: sz.ac }, stackParts(listOf('attack', 'ranged')));
  // CMB uses attack-roll bonuses, except size bonuses (CMB has its own special size modifier)
  const cmbList = [...(mods.cmb || []), ...listOf('attack', 'melee').filter(m => m.type !== 'size')];
  d.cmb = bab + M('str') + sz.cmb + num(c.cmbMisc) + stack(cmbList).total;
  bd.cmb = parts({ label: 'Base attack bonus', value: bab }, { label: 'Str modifier', value: M('str') }, { label: `Size (${size}, maneuvers)`, value: sz.cmb }, { label: 'Misc', value: num(c.cmbMisc) }, stackParts(cmbList));
  const cmdAc = Object.entries(acSt.byType).filter(([t]) => CMD_AC_TYPES.has(t)).reduce((s, [, v]) => s + v, 0);
  const cmdBuffs = stack(listOf('cmd')).total;
  d.cmd = 10 + bab + M('str') + M('dex') + sz.cmb + num(c.cmdMisc) + cmdAc + cmdBuffs;
  // What the number is made of, after the base 10. The AC bonuses of the kinds CMD counts, and every AC penalty (rage's -2, for one), are part of it.
  const cmdBd = (dexOk, acOk) => parts({ label: 'Base attack bonus', value: bab }, { label: 'Str modifier', value: M('str') }, dexOk && { label: 'Dex modifier', value: M('dex') },
    { label: `Size (${size}, maneuvers)`, value: sz.cmb }, { label: 'Misc', value: num(c.cmdMisc) },
    stackParts(acList.filter(m => CMD_AC_TYPES.has(m.type || 'untyped') && acOk(m))).map(p => ({ ...p, label: p.label + ' (also counts for AC)' })), stackParts(listOf('cmd')));
  bd.cmd = cmdBd(true, () => true);
  d.cmdFlat = d.cmd - Math.max(M('dex'), 0) - Math.max(dodge, 0); // flat-footed loses a Dex bonus; a Dex penalty stays
  bd.cmdFlat = cmdBd(M('dex') < 0, m => !dodgeBonus(m));

  for (let w of c.weapons) {
    const ranged = !!w.ranged;
    // Weapon Finesse: a light melee weapon (or rapier, whip...) left on automatic attacks with Dexterity when that is better; setting the ability on the weapon overrides it
    const finesse = !opts.noAuto && !w.ability && !ranged && canFinesse(w) && (c.feats || []).some(f => featName(f) === 'weapon finesse') && M('dex') > M('str');
    const abil = w.ability || (ranged || finesse ? 'dex' : 'str');
    // Weapon Focus / Specialization (and the greater ones) for this weapon; Improved Critical sets the weapon's flag; Improved Natural Attack steps its dice
    const ft = opts.noAuto ? featsForAttack([], () => false) : featsForAttack(c.feats, ch => weaponIs(w, ch));
    const focusAtk = ft.atk, specDmg = ft.dmg, impCrit = ft.impCrit;
    if (ft.steps && w.damage) w = { ...w, damage: stepDice(w.damage, ft.steps) };
    const fx = weaponFx(impCrit && !w.improvedCritical ? { ...w, improvedCritical: true } : w);
    const condAtk = fx.conds.filter(x => x.on).reduce((n, x) => n + x.atk, 0), condDmg = fx.conds.filter(x => x.on).reduce((n, x) => n + x.dmg, 0);
    const atkBase = bab + M(abil) + sz.ac + num(w.enh) + fx.atkMasterwork + condAtk + num(w.misc) + focusAtk + (ranged ? rangedSt.total : meleeSt.total);
    const iters = fx.speed && !d.extraAttacks ? [d.iteratives[0], ...d.iteratives] : d.iteratives; // a speed weapon: one more attack at the best bonus (Haste does not stack with it)
    const attacks = iters.map(i => atkBase - bab + i);
    // Which ability adds to damage: Strength unless the weapon says otherwise (a ranged weapon adds nothing on "auto"; thrown weapons and composite bows are set to Str on the weapon).
    const dAb = ['str', 'dex', 'con', 'int', 'wis', 'cha'].includes(w.dmgAbility) ? w.dmgAbility : 'str';
    const mult = w.dmgAbility === 'none' ? 0 : w.dmgMult === undefined || w.dmgMult === '' ? (ranged && !w.dmgAbility ? 0 : 1) : num(w.dmgMult);
    const strM = M(dAb);
    const strDmg = strM < 0 && mult > 0 ? strM : Math.floor(strM * mult);
    const scaled = ranged ? 0 : Math.floor(meleeDmgScaled.total * (mult === 1.5 ? 1.5 : mult === 0.5 ? 0.5 : 1));
    const dmgBonus = strDmg + num(w.enh) + condDmg + fx.dmgPenalty + num(w.dmgMisc) + specDmg + (ranged ? rangedDmg.total : meleeDmg.total) + scaled;
    const atkBuffs = stackParts(listOf('attack', ranged ? 'ranged' : 'melee'));
    bd[`weapons.${d.weapons.length}.attack`] = parts({ label: 'Base attack bonus', value: bab }, { label: ABIL_SHORT[abil] + ' modifier', value: M(abil) }, { label: `Size (${size})`, value: sz.ac }, { label: 'Weapon enhancement', value: num(w.enh) }, { label: 'Masterwork', value: fx.atkMasterwork }, { label: 'Bane (enhancement against its type)', value: condAtk }, { label: 'Misc (attack)', value: num(w.misc) }, { label: 'Weapon Focus', value: focusAtk }, atkBuffs);
    bd[`weapons.${d.weapons.length}.damage`] = parts({ label: mult === 1 ? ABIL_SHORT[dAb] + ' modifier' : mult === 0 ? ABIL_SHORT[dAb] + ' modifier (not added)' : `${ABIL_SHORT[dAb]} modifier (${mult === 1.5 ? 'x1.5, two-handed' : mult === 0.5 ? 'x0.5, off-hand' : 'x' + mult})`, value: strDmg }, { label: 'Weapon enhancement', value: num(w.enh) }, { label: 'Bane (enhancement against its type)', value: condDmg }, { label: `Material: ${(fx.material || 'special').toLowerCase()}`, value: fx.dmgPenalty }, { label: 'Misc (damage)', value: num(w.dmgMisc) }, { label: 'Weapon Specialization', value: specDmg }, stackParts((ranged ? listOf('damage', 'rangedDamage') : listOf('damage', 'meleeDamage')).filter(m => !m.scale)), ranged ? [] : stackParts(listOf('damage', 'meleeDamage').filter(m => m.scale)), // Power Attack by name, then what two hands or the off hand change
      { label: mult === 1.5 ? 'Two-handed (x1.5 on those)' : 'Off-hand (x0.5 on those)', value: scaled - meleeDmgScaled.total });
    // Critical hits: the threat range (doubled by keen or Improved Critical) and the multiplier come from the Crit box.
    const cr = parseCrit(w.crit);
    const crit = cr && { min: fx.keen ? doubleThreat(cr.min) : cr.min, mult: cr.mult };
    const dmgFlat = n => (n ? (n > 0 ? '+' : '') + n : '');
    const extraText = fx.extras.map(x => '+' + x.dice).join('');
    const critBase = crit && multiplyDice(w.damage, crit.mult);
    const critExtras = crit ? fx.critExtras(crit.mult) : [];
    d.weapons.push({
      attack: attacks[0], attacks, ability: abil,
      attackText: attacks.map(sign).join('/'),
      damageText: `${w.damage || '—'}${dmgFlat(dmgBonus)}${extraText}`,
      dice: w.damage || '', // after Improved Natural Attack's step: what a critical hit, a mounted charge or Vital Strike multiplies
      dmgBonus, extras: fx.extras, fxSummary: fx.summary, fxWarn: fx.warn,
      crit: crit ? critLabel(crit) : '', critMin: crit ? crit.min : 20,
      // Dice and bonuses are multiplied on a critical hit; extra dice from enchantments (flaming, bane...) are not, and bursts add their own.
      critText: crit && critBase ? `${critBase}${dmgFlat(dmgBonus * crit.mult)}${extraText}${critExtras.map(x => '+' + x.dice).join('')}` : '',
      critExtras,
    });
  }

  // ---- skills ----
  const csSet = classSkillSet(c, classesByName);
  // Bonuses to every skill, plus those aimed at this one by name ("skill:Stealth": a cloak of elvenkind); one stack, so two competence bonuses do not add up
  const skillMods = s => listOf('skills', 'checks', ...new Set([s.name, skillKey(s), s.name.replace(/ \(.*/, '')].map(n => 'skill:' + n)));
  // Skill feats: +2 to two skills (+4 once that skill has 10 ranks); Skill Focus is +3 (+6) to the skill named in its choice box
  const featSkillBonus = (name, ranks) => {
    let b = 0;
    if (opts.noAuto) return 0;
    for (const f of c.feats || []) {
      const fn = featName(f);
      const hit = SKILL_FEATS[fn] ? SKILL_FEATS[fn].includes(name) : fn === 'skill focus' && skillOfFeat(f) === name.toLowerCase();
      if (hit) b += (fn === 'skill focus' ? 3 : 2) * (ranks >= 10 ? 2 : 1);
    }
    return b;
  };
  const humanBonus = race.bonusSkill ? 1 : 0;
  // Skill points follow the Intelligence you have for good: base, race, level increases, Misc (an inherent bonus from a tome or wish) and other lasting
  // item bonuses. A spell such as Fox's Cunning, a temp bonus or ability damage does not hand out (or take away) ranks for every level you already have.
  // Nor does an enhancement bonus (a headband, or the Enh box): a headband of vast intelligence instead grants ranks equal to your Hit Dice in one chosen
  // skill per +2 (Core Rulebook), listed in d.skillPoints.headband for the player to put in that skill.
  const intItems = (c.gear || []).flatMap(g => wornEffects(g).map(e => ({ ...e, item: g.name || 'Item' }))).filter(e => e.target === 'int')
    .map(e => ({ value: evalExpr(e.value, vars), type: e.type || 'untyped', source: e.item }));
  const ib = c.abilities.int;
  const intEnh = [...intItems.filter(e => e.type === 'enhancement'), { value: num(ib.enh), type: 'enhancement', source: 'Enh box' }].filter(e => e.value > 0)
    .reduce((best, e) => (!best || e.value > best.value ? e : best), null); // enhancement bonuses do not stack: the best one is the one worn
  const intBonuses = [...intItems.filter(e => e.type !== 'enhancement'), { value: num(ib.misc), type: 'untyped', source: 'Misc box' }];
  const intScoreForRanks = num(ib.base) + (race.mods.int || 0) + (increases.int || 0) + stack(intBonuses).total - num(ib.drain);
  const intForRanks = mod(intScoreForRanks);
  // Where the Int score used for ranks comes from, for the hover on "Ranks spent"
  const intParts = parts({ label: 'Base', value: num(ib.base) }, { label: 'Race', value: race.mods.int || 0 }, { label: 'Level increases', value: increases.int || 0 },
    stackParts(intBonuses).filter(p => !p.ignored).map(p => ({ ...p, label: p.label.replace(/ \(.*\)$/, '') })), { label: 'Drain', value: -num(ib.drain) });
  d.skillPoints = { intMod: intForRanks, intScore: intScoreForRanks, intParts,
    headband: intEnh && intEnh.value >= 2 && lvl ? { source: intEnh.source, bonus: intEnh.value, skills: Math.floor(intEnh.value / 2), ranks: lvl } : null };
  let available = 0;
  const byClass = {}; // {cls: {levels, perLevel}}: each level gets the class's ranks + Int modifier (at least 1)
  for (const lu of c.levelUps) {
    const cls = classesByName[lu.cls];
    const perLevel = Math.max(1, (cls?.skill_ranks || 0) + intForRanks);
    const row = byClass[lu.cls] ||= { cls: lu.cls, levels: 0, classRanks: cls?.skill_ranks || 0, perLevel };
    row.levels++;
    available += perLevel + humanBonus + (lu.fcb === 'skill' ? 1 : 0);
  }
  d.skillPoints.byClass = Object.values(byClass);
  d.skillPoints.human = humanBonus * lvl;
  d.skillPoints.fcb = c.levelUps.filter(l => l.fcb === 'skill').length;
  let spent = 0;
  for (const s of c.skills) {
    const def = SKILL_BY_NAME[s.name] || SKILL_BY_NAME[s.name.replace(/ \(.*/, '')] || { ability: 'int', trained: false, acp: false };
    const key = skillKey(s);
    const isClass = s.classSkill || auto.classSkills.has(s.name) || csSet.has(s.name) || csSet.has(s.name.replace(/ \(.*/, ''));
    const ranks = num(s.ranks);
    spent += ranks;
    // a trait names "Knowledge (local)" in full, other skills by name (Perform, not Perform (sing))
    const traitSkills = auto.skills.filter(x => x.skill === s.name || x.skill === s.name.replace(/ \(.*/, ''));
    const traitSkill = stack(traitSkills);
    // shadow, slick, silent moves: a competence bonus from the armor you wear, so it does not stack with a cloak of elvenkind's
    const armorSkill = d.armorFx.skills[s.name] || 0;
    const own = [...skillMods(s), { value: armorSkill, type: 'competence', source: 'Armor' }];
    let total = ranks + M(def.ability) + (isClass && ranks > 0 ? 3 : 0) + num(s.misc) + stack(own).total + featSkillBonus(s.name.replace(/ \(.*/, ''), ranks) + traitSkill.total;
    if (def.acp) total += acp;
    if (s.name === 'Stealth') total += sz.stealth;
    if (s.name === 'Fly') total += sz.fly;
    bd[`skills.${key}.total`] = parts({ label: 'Ranks', value: ranks }, { label: ABIL_SHORT[def.ability] + ' modifier', value: M(def.ability) }, { label: 'Class skill', value: isClass && ranks > 0 ? 3 : 0 }, { label: 'Misc', value: num(s.misc) }, stackParts(own), { label: 'Feats', value: featSkillBonus(s.name.replace(/ \(.*/, ''), ranks) }, stackParts(traitSkills), { label: 'Armor check penalty', value: def.acp ? acp : 0 }, { label: `Size (${size})`, value: s.name === 'Stealth' ? sz.stealth : s.name === 'Fly' ? sz.fly : 0 });
    d.skills[key] = { total, isClass, ability: def.ability, trained: def.trained, untrainedBlocked: def.trained && ranks === 0, acp: def.acp, overMax: ranks > lvl };
  }
  d.skillPoints = { ...d.skillPoints, available, spent, maxRanks: lvl };

  // ---- feats ----
  d.featSlots = Math.ceil(lvl / 2) + (race.bonusFeat ? 1 : 0);
  d.abilityIncreases = Math.floor(lvl / 4);

  // ---- XP ----
  const track = XP_TRACKS[c.xpTrack] || XP_TRACKS.medium;
  d.xp = { next: track[lvl] ?? null, levelByXp: track.filter(x => num(c.xp) >= x).length };

  // ---- spellcasting ----
  const clSt = stack(listOf('cl'));
  const concSt = stack(listOf('concentration'));
  const srSt = stack(listOf('srCheck')); // Spell Penetration, Elven Magic: caster level checks to overcome spell resistance only
  for (const [cls, n] of Object.entries(levels)) {
    const def = classesByName[cls];
    if (!def?.casting) continue;
    const en = castLevels[cls]; // with the prestige class levels that advance this class's spellcasting
    if (!en) continue; // every level of it counts for another class's spells
    const row = def.levels[Math.min(en, 20) - 1];
    const cast = def.casting;
    const statMod = M(cast.stat);
    // Diminished Spellcasting archetypes (e.g. kensai): one fewer spell per day of each level.
    const diminished = archetypesOf(c, cls).some(a => a.diminished);
    const cl = Math.max(0, en + (cast.cl_offset || 0)) + clSt.total;
    const book = c.spellbooks?.[cls] || {};
    const slots = [], known = [], dcs = [], prepared = [];
    for (let sl = 0; sl <= 9; sl++) {
      const base = row.spells_per_day?.[sl];
      const canCast = d.abilities[cast.stat].score >= 10 + sl;
      if (base == null || !canCast) slots.push(sl === 0 && (cast.kind === 'spontaneous') && row.spells_known?.[0] != null ? Infinity : null);
      else slots.push(Math.max(0, base - (diminished && sl > 0 ? 1 : 0)) + bonusSpells(statMod, sl) + (book.extraSlot && sl > 0 ? 1 : 0));
      known.push(row.spells_known?.[sl] ?? null);
      prepared.push(row.spells_prepared?.[sl] ?? null);
      dcs.push(10 + sl + statMod);
    }
    bd[`spellcasting.${cls}.cl`] = parts({ label: `${cls} levels`, value: n }, { label: 'Prestige class levels', value: en - n }, { label: 'Class caster level adjustment', value: cast.cl_offset || 0 }, stackParts(listOf('cl')));
    bd[`spellcasting.${cls}.srCheck`] = parts({ label: 'Caster level', value: cl }, stackParts(listOf('srCheck')));
    bd[`spellcasting.${cls}.concentration`] = parts({ label: 'Caster level', value: cl }, { label: ABIL_SHORT[cast.stat] + ' modifier', value: statMod }, stackParts(listOf('concentration')));
    // Spell Focus / Greater Spell Focus: +1 to the save DC of spells of that school (the DC row is per spell level, so the schools are listed beside it)
    const focus = {};
    if (!opts.noAuto) for (const f of c.feats || []) {
      const fn = featName(f), school = featChoice(f);
      if ((fn === 'spell focus' || fn === 'greater spell focus') && school) focus[school] = (focus[school] || 0) + 1;
    }
    d.spellcasting[cls] = {
      focus, cl, stat: cast.stat, statMod, kind: cast.kind, lists: cast.lists, slots, known, prepared, dcs,
      concentration: cl + statMod + concSt.total, srCheck: cl + srSt.total, maxLevel: cast.max_level, extracts: !!cast.extracts, hasExtraSlot: !!cast.domain,
    };
  }
  // ---- spell-like abilities: caster level is the character's level unless the ability says otherwise; the save DC uses the ability named on it (Charisma by default) ----
  d.spellLikes = (c.spellLikes || []).map((s, i) => {
    const stat = ['int', 'wis', 'cha'].includes(s.ability) ? s.ability : 'cha';
    const mod = M(stat), cl = Math.max(0, num(s.cl) || d.level), lvl = Math.max(0, Math.min(9, Math.floor(num(s.level))));
    const max = Math.max(0, Math.floor(num(s.perDay))), unlimited = !max;
    bd[`spellLikes.${i}.cl`] = parts({ label: s.cl ? 'Caster level of this ability' : 'Character level', value: cl });
    bd[`spellLikes.${i}.concentration`] = parts({ label: 'Caster level', value: cl }, { label: ABIL_SHORT[stat] + ' modifier', value: mod });
    bd[`spellLikes.${i}.srCheck`] = parts({ label: 'Caster level', value: cl }, stackParts(listOf('srCheck')));
    return { cl, stat, mod, level: lvl, dc: 10 + lvl + mod, concentration: cl + mod, srCheck: cl + srSt.total, unlimited, max, left: unlimited ? Infinity : Math.max(0, max - Math.floor(num(s.used))) };
  });
  return d;
}
