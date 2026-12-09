// Stat blocks for animal companions and eidolons, computed from the progression tables and species /
// base-form data in data/companions.json (built by tools/companions.py).
import { mod, num, sign } from './calc.js';
import { SIZES, SKILLS } from './data.js';
import { companionGear, reducedSpeed } from './compgear.js';
import { stepDice, featsForAttack, attackIs } from './featchoice.js';
import { companionArchetype, addLandSpeed, addMove } from './comparchetypes.js';

export const ANIMAL_SKILLS = ['Acrobatics', 'Climb', 'Escape Artist', 'Fly', 'Intimidate', 'Perception', 'Stealth', 'Survival', 'Swim'];
export const EIDOLON_SKILLS = ['Bluff', 'Craft', 'Knowledge (planes)', 'Perception', 'Sense Motive', 'Stealth'];
const ABIL = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
const SIZE_ORDER = ['Fine', 'Diminutive', 'Tiny', 'Small', 'Medium', 'Large', 'Huge', 'Gargantuan', 'Colossal'];
const SKILL_ABILITY = {
  Acrobatics: 'dex', Appraise: 'int', Bluff: 'cha', Climb: 'str', Craft: 'int', Diplomacy: 'cha', 'Disable Device': 'dex',
  Disguise: 'cha', 'Escape Artist': 'dex', Fly: 'dex', 'Handle Animal': 'cha', Heal: 'wis', Intimidate: 'cha', Linguistics: 'int',
  Perception: 'wis', Perform: 'cha', Profession: 'wis', Ride: 'dex', 'Sense Motive': 'wis', 'Sleight of Hand': 'dex',
  Spellcraft: 'int', Stealth: 'dex', Survival: 'wis', Swim: 'str', 'Use Magic Device': 'cha',
};
export const skillAbility = s => SKILL_ABILITY[s] || (s.startsWith('Knowledge') ? 'int' : 'int');

// Skills anyone may try without ranks. Craft and Perform need a specialty, so they are left out.
const UNTRAINED = SKILLS.filter(k => !k.trained && k.name !== 'Craft' && k.name !== 'Perform').map(k => k.name);
/**
 * The skills a stat block does not list that the companion can still roll untrained: the ability modifier, size
 * (Stealth, Fly) and whatever `extra(name)` adds as [{label, value}] (gear, barding, racial bonuses). A creature with
 * no score in the skill's ability (a mindless one's Int) cannot make the check, so the skill is skipped.
 */
export function untrainedSkills(s, extra = () => []) {
  const have = new Set((s.skills || []).map(k => k.name));
  const sz = s.sizeMods || {};
  return UNTRAINED.filter(n => !have.has(n) && s.mods?.[skillAbility(n)] != null).map(name => {
    const ab = skillAbility(name);
    const parts = [{ label: `${ab.toUpperCase()} modifier`, value: s.mods[ab] },
      { label: 'Size', value: name === 'Stealth' ? sz.stealth || 0 : name === 'Fly' ? sz.fly || 0 : 0 }, ...extra(name)].filter(p => p.value);
    return { name, total: parts.reduce((n, p) => n + p.value, 0), parts };
  });
}
/** Gear's share of a skill check: worn items, the barding's armor check penalty (Str and Dex skills) and its abilities. */
const gearSkillParts = (gear, name) => {
  const bard = gear.barding, ab = skillAbility(name);
  return [{ label: 'Gear', value: gear.skill(name) }, { label: 'Barding check penalty', value: bard && (ab === 'str' || ab === 'dex') ? bard.acp : 0 },
    { label: 'Barding', value: bard?.fx.skills[name] || 0 }];
};

// Natural attacks: primary unless listed here (Core Rulebook "Natural Attacks").
const SECONDARY = new Set(['hoof', 'hooves', 'tentacle', 'wing', 'wing buffet', 'pincer', 'pincers', 'tail', 'tail slap']);
// Eidolon evolutions that add natural attacks: [name, count, Medium damage, secondary]
const EVOLUTION_ATTACKS = {
  Bite: ['bite', 1, '1d6'], Claws: ['claw', 2, '1d4'], Gore: ['gore', 1, '1d6'], Hooves: ['hoof', 2, '1d4', true],
  Pincers: ['pincer', 2, '1d6', true], Rake: ['rake', 2, '1d4'], Slam: ['slam', 1, '1d8'], Sting: ['sting', 1, '1d4'],
  'Tail Slap': ['tail slap', 1, '1d6', true], Tentacle: ['tentacle', 1, '1d4', true], 'Wing Buffet': ['wing', 2, '1d4', true],
};
export { stepDice };

/** Total levels that count toward an animal companion (Core Rulebook + APG/ACG classes). */
export function animalCompanionLevel(levels) {
  if (levels._animal != null) return levels._animal;
  return (levels.Druid || 0) + (levels.Hunter || 0) + Math.max(0, (levels.Ranger || 0) - 3) + (levels.Cavalier || 0) + (levels.Samurai || 0);
}

/** Levels that count toward a familiar (wizard, sorcerer and witch levels stack). */
export function familiarLevel(levels) {
  if (levels._familiar != null) return levels._familiar;
  return (levels.Wizard || 0) + (levels.Sorcerer || 0) + (levels.Witch || 0);
}

// Names that mean "this character has a familiar": the arcanist's Familiar exploit, however it was entered.
const NOT_A_SOURCE = /^(improved|evolved|unfettered|enhanced|greater|tumor|mythic) /;
const isFamiliarGrant = n => /(^|[\s:(\-–—])familiar\)?$/.test(n) && !NOT_A_SOURCE.test(n);

/** Lower-cased names of everything the character has picked: feats, traits, abilities, class features, plus level notes that mention a familiar. */
export function ownedNames(c, features = []) {
  const names = [];
  for (const k of ['feats', 'traits', 'specials']) for (const f of c[k] || []) if (f.name) names.push(f.name);
  for (const f of features) if (f.name) names.push(f.name);
  for (const l of c.levelUps || []) if (/familiar/i.test(l.notes || '')) names.push('familiar');
  return names.map(n => n.toLowerCase().replace(/\s+/g, ' ').trim());
}

/**
 * Levels that count toward a familiar and an animal companion once chosen abilities, feats and archetypes are included,
 * with a plain-language reason for each part. `names` comes from ownedNames; `archs` is the lower-cased archetype names.
 */
export function companionSources(levels, names = [], archs = [], charLevel = 0) {
  const has = re => names.some(n => re.test(n));
  const arch = re => archs.some(a => re.test(a));
  const fam = [], animal = [];
  const part = (list, n, why) => { if (n > 0) list.push({ n, why }); };
  part(fam, levels.Wizard || 0, 'Wizard levels');
  part(fam, levels.Sorcerer || 0, 'Sorcerer levels');
  part(fam, levels.Witch || 0, 'Witch levels');
  if (levels.Arcanist && has({ test: isFamiliarGrant })) part(fam, levels.Arcanist, 'Arcanist levels (Familiar exploit)');
  if (levels.Shaman) part(fam, levels.Shaman, 'Shaman levels (spirit animal)');
  if (levels.Bard >= 2 && arch(/sea singer/)) part(fam, levels.Bard, 'Bard levels (sea singer)');
  if (levels.Druid && arch(/blight druid/)) part(fam, levels.Druid, 'Druid levels (blight druid familiar)');
  part(animal, levels.Druid || 0, 'Druid levels');
  part(animal, levels.Hunter || 0, 'Hunter levels');
  part(animal, Math.max(0, (levels.Ranger || 0) - 3), 'Ranger levels −3');
  part(animal, levels.Cavalier || 0, 'Cavalier levels (mount)');
  part(animal, levels.Samurai || 0, 'Samurai levels (mount)');
  if ((levels.Paladin || 0) >= 5) part(animal, levels.Paladin, 'Paladin levels (divine bond mount)'); // the paladin's level is the mount's effective druid level (no −3: that is the ranger)
  if (levels.Cleric && has(/^link to the wild$/)) part(animal, Math.max(0, levels.Cleric - 3), 'Cleric levels −3 (Animal domain)');
  const sum = l => l.reduce((t, x) => t + x.n, 0);
  // Unicorn Charger (Legendary Games): its levels stack with the class that grants the mount (paladin 6 / charger 2 → 6 + 2 = 8).
  if (sum(animal)) part(animal, levels['Unicorn Charger'] || 0, 'Unicorn Charger levels (unicorn mount)');
  if (!sum(animal) && has(/^animal ally$/) && charLevel) part(animal, Math.max(1, charLevel - 3), 'character level −3 (Animal Ally feat)');
  if (sum(animal) && has(/^boon companion$/) && charLevel) {
    const extra = Math.min(charLevel, sum(animal) + 4) - sum(animal);
    part(animal, extra, 'Boon Companion feat');
  }
  const fmt = l => (l.length === 1 ? l[0].why : l.map(x => `${x.n} from ${x.why}`).join(' + '));
  // The Improved Familiar feat, or a class ability that works like it (demonic apostle, fiendish vessel).
  const improved = has({ test: n => /^improved familiar/.test(n) && !/mythic/.test(n) || /^(demonic|fiendish) familiar$/.test(n) });
  return { familiar: sum(fam), familiarWhy: fmt(fam), animal: sum(animal), animalWhy: fmt(animal), improved };
}

/** `levels` plus the extra companion levels from chosen abilities, feats and archetypes (read by familiarLevel and animalCompanionLevel). */
export function withCompanionSources(levels, c, features, archs, charLevel) {
  const s = companionSources(levels, ownedNames(c, features), archs, charLevel);
  return { ...levels, _familiar: s.familiar, _animal: s.animal, _improved: s.improved, _why: { familiar: s.familiarWhy, animal: s.animalWhy } };
}

const AXIS = { L: 0, G: 0, N: 1, C: 2, E: 2 };
/** [law, good] position of an alignment code ('LG', 'N', 'CE'): 0 is lawful / good, 1 neutral, 2 chaotic / evil. `null` for "Any". */
export function alignmentAxes(a) {
  const s = String(a || '').trim().toUpperCase();
  if (s === 'N' || s === 'TN') return [1, 1];
  return /^[LNC][GNE]$/.test(s) ? [AXIS[s[0]], AXIS[s[1]]] : null;
}
/** Improved Familiar: the master's alignment may be up to one step from the familiar's on each axis. Unknown alignments pass. */
export function alignmentWithinOneStep(master, familiar) {
  const m = alignmentAxes(master), f = alignmentAxes(familiar);
  return !m || !f || (Math.abs(m[0] - f[0]) <= 1 && Math.abs(m[1] - f[1]) <= 1);
}

/** Every familiar kind: the standard list, then the Improved Familiar list. */
export const familiarKinds = data => [...data.species, ...(data.improved || [])];

/** What an improved familiar or a templated one asks of its master: [{ok, text}]. Empty for a plain standard familiar. */
export function familiarRequirements(sp, tpl, level, master = {}) {
  const need = sp.improved ? { al: sp.alignment, lvl: sp.minLevel } : tpl ? { al: tpl.alignment, lvl: tpl.minLevel } : null;
  if (!need) return [];
  const out = [];
  if (master.improvedFamiliar != null) out.push({ ok: !!master.improvedFamiliar, text: 'Improved Familiar feat (or an ability that grants it)' });
  if (need.al !== 'Any') {
    out.push({ ok: !master.alignment || alignmentWithinOneStep(master.alignment, need.al),
      text: `Alignment within one step of ${need.al} on each axis${master.alignment ? ` (yours is ${master.alignment})` : ''}` });
  }
  out.push({ ok: level >= need.lvl, text: `Arcane caster level ${need.lvl}+ (master level here is ${level})` });
  return out;
}

const crValue = s => { const m = String(s || '').match(/^(\d+)(?:\/(\d+))?$/); return m ? (m[2] ? +m[1] / +m[2] : +m[1]) : 0; };
export const FAMILIAR_CLASS_SKILLS = ['Acrobatics', 'Climb', 'Fly', 'Perception', 'Stealth', 'Swim'];

const hasFeat = (comp, name) => (comp.feats || []).some(f => (f.name || '').toLowerCase() === name.toLowerCase());
const featCount = (comp, name) => (comp.feats || []).filter(f => (f.name || '').toLowerCase() === name.toLowerCase()).length;

/**
 * @param comp     companion record from c.companions
 * @param levels   owner's class levels ({Druid: 5, ...})
 * @param data     companions.json
 * @param master   the owner's numbers a familiar borrows: {bab, saves: {fort, ref, will}, hp, ranks: {skill: ranks}}
 */
export function computeCompanion(comp, levels, data, master = {}) {
  if (comp.kind === 'familiar') return computeFamiliar(comp, levels, data.familiar, master);
  if (comp.kind === 'animal') return computeAnimal(comp, levels, data.animal);
  if (comp.kind === 'eidolon') return computeEidolon(comp, levels, data.eidolon);
  return null;
}

function finish(out, comp) {
  const gear = companionGear(comp); // barding and worn items (compgear.js)
  for (const a of ABIL) if (out.abilities[a] != null) out.abilities[a] += gear.stat(a);
  const M = a => (out.abilities[a] == null ? 0 : mod(out.abilities[a]));
  out.mods = Object.fromEntries(ABIL.map(a => [a, out.abilities[a] == null ? null : M(a)]));
  const sz = SIZES[out.size] || SIZES.Medium;
  out.sizeMods = sz;
  const dodge = hasFeat(comp, 'Dodge') ? 1 : 0;
  const bard = gear.barding;
  if (bard && out.bardingTraining) { // the charger archetype: lighter penalties, and medium (later heavy) barding does not slow it
    const t = out.bardingTraining;
    bard.acp = Math.min(0, bard.acp + t.steps) || 0;
    if (bard.maxDex != null) bard.maxDex += t.steps;
    if (bard.category === 'medium' || t.heavy) bard.slows = false;
  }
  const dexAc = bard?.maxDex != null ? Math.min(M('dex'), bard.maxDex) : M('dex'); // barding's max Dex bonus
  out.ac = { total: 10 + out.natural + dexAc + sz.ac + dodge + num(comp.acMisc) + gear.stat('ac'), touch: 10 + dexAc + sz.ac + dodge + gear.touchAc(),
    flat: 10 + out.natural + Math.min(0, dexAc) + sz.ac + num(comp.acMisc) + gear.flatAc(), natural: out.natural, gear: gear.stat('ac'), dexCapped: dexAc < M('dex') };
  out.gear = { barding: bard, ac: gear.stat('ac') };
  if (bard?.slows) out.speed = String(out.speed || '').replace(/^(\d+)/, n => String(reducedSpeed(+n)));
  if (gear.stat('speed')) out.speed = String(out.speed || '').replace(/^(\d+)/, n => String(+n + gear.stat('speed')));
  const gearNotes = bard ? [...bard.fx.dr.map(x => `DR ${x}`), bard.fx.fort ? `fortification ${bard.fx.fort}%` : '', bard.fx.sr ? `SR ${bard.fx.sr}` : '', ...bard.fx.resist.map(r => `resist ${r.type} ${r.n}`)].filter(Boolean) : [];
  if (gearNotes.length) out.qualities = [out.qualities, ...gearNotes.map(x => x + ' (barding)')].filter(Boolean).join(', ');
  const hpAb = out.hpAbility || 'con', hpAbName = hpAb[0].toUpperCase() + hpAb.slice(1); // an undead companion's Charisma stands in for Constitution
  const conHp = out.abilities[hpAb] == null ? 0 : M(hpAb) * out.hd;
  out.hpBonus = conHp;
  const toughness = hasFeat(comp, 'Toughness') ? Math.max(3, out.hd) : 0;
  out.hp = out.hpFixed != null ? Math.max(1, out.hpFixed + num(comp.hpMisc))
    : Math.max(1, Math.floor(out.hd * out.hdAvg) + conHp + toughness + num(comp.hpMisc) + gear.stat('hp'));
  const baseSaves = { ...out.saves };
  out.saves.fort += M(hpAb) + (hasFeat(comp, 'Great Fortitude') ? 2 : 0) + gear.stat('saves', 'fort');
  out.saves.ref += M('dex') + (hasFeat(comp, 'Lightning Reflexes') ? 2 : 0) + gear.stat('saves', 'ref');
  out.saves.will += M('wis') + (hasFeat(comp, 'Iron Will') ? 2 : 0) + gear.stat('saves', 'will');
  const extra = out.extra || {}, sumParts = l => (l || []).reduce((n, x) => n + x.value, 0); // an archetype's own bonuses, as parts
  out.init = M('dex') + (hasFeat(comp, 'Improved Initiative') ? 4 : 0) + gear.stat('init') + sumParts(extra.init);
  const P = (...xs) => xs.filter(p => p.value);
  out.bd = {
    fort: P({ label: 'Base save', value: baseSaves.fort }, { label: `${hpAbName} modifier`, value: M(hpAb) }, { label: 'Great Fortitude', value: hasFeat(comp, 'Great Fortitude') ? 2 : 0 }, { label: 'Gear', value: gear.stat('saves', 'fort') }),
    ref: P({ label: 'Base save', value: baseSaves.ref }, { label: 'Dex modifier', value: M('dex') }, { label: 'Lightning Reflexes', value: hasFeat(comp, 'Lightning Reflexes') ? 2 : 0 }, { label: 'Gear', value: gear.stat('saves', 'ref') }),
    will: P({ label: 'Base save', value: baseSaves.will }, { label: 'Wis modifier', value: M('wis') }, { label: 'Iron Will', value: hasFeat(comp, 'Iron Will') ? 2 : 0 }, { label: 'Gear', value: gear.stat('saves', 'will') }),
    init: P({ label: 'Dex modifier', value: M('dex') }, { label: 'Improved Initiative', value: hasFeat(comp, 'Improved Initiative') ? 4 : 0 }, { label: 'Gear', value: gear.stat('init') }, ...(extra.init || [])),
    cmb: P({ label: 'Base attack bonus', value: out.bab }, { label: 'Str modifier', value: M('str') }, { label: `Size (${out.size}, maneuvers)`, value: sz.cmb }),
  };
  out.cmb = out.bab + M('str') + sz.cmb + gear.stat('cmb');
  out.cmd = 10 + out.bab + M('str') + M('dex') + sz.cmb + dodge + gear.stat('cmd') + sumParts(extra.cmd);
  // Natural attacks: full BAB; Str (or Dex with Weapon Finesse); secondary attacks -5 (-2 with Multiattack) and ½ Str.
  const finesse = (out.finesseAlways || hasFeat(comp, 'Weapon Finesse')) && M('dex') > M('str');
  const multi = hasFeat(comp, 'Multiattack') || (out.multiattackSpecial && out.attacks.reduce((n, a) => n + a.count, 0) >= 3);
  const totalAttacks = out.attacks.reduce((n, a) => n + a.count, 0);
  const strM = M('str');
  out.attacks = out.attacks.map(a => {
    const secondary = a.secondary ?? SECONDARY.has(a.name);
    const gearAtk = gear.stat('attack', 'melee'), gearDmg = gear.stat('damage', 'meleeDamage');
    // Weapon Focus, Weapon Specialization, Improved Natural Attack and Improved Critical taken for this attack (the feat's "for" choice)
    const ft = featsForAttack(comp.feats, ch => attackIs(a.name, ch));
    const dice = a.dice && ft.steps ? stepDice(a.dice, ft.steps) : a.dice;
    const bonus = out.bab + (finesse ? M('dex') : strM) + sz.ac + num(comp.attackMisc) + gearAtk + ft.atk - (secondary ? (multi ? 2 : 5) : 0);
    const mult = totalAttacks === 1 && !secondary ? 1.5 : secondary ? 0.5 : 1;
    const dmg = (strM < 0 ? strM : Math.floor(strM * mult)) + gearDmg + ft.dmg;
    const parts = P({ label: 'Base attack bonus', value: out.bab }, { label: finesse ? 'Dex modifier (Weapon Finesse)' : 'Str modifier', value: finesse ? M('dex') : strM }, { label: `Size (${out.size})`, value: sz.ac }, { label: 'Misc attack bonus', value: num(comp.attackMisc) }, { label: 'Gear', value: gearAtk }, { label: 'Weapon Focus', value: ft.atk }, { label: multi ? 'Secondary attack (Multiattack)' : 'Secondary attack', value: secondary ? -(multi ? 2 : 5) : 0 });
    const crit = ft.impCrit ? ', 19–20' : '';
    return { ...a, dice, baseDice: a.dice, feats: ft, parts, secondary, bonus, damage: dice ? `${dice}${dmg ? sign(dmg) : ''}` : '',
      text: `${a.count > 1 ? a.count + ' ' : ''}${a.count > 1 ? plural(a.name) : a.name} ${sign(bonus)} (${dice ? dice + (dmg ? sign(dmg) : '') : '—'}${crit}${a.extra ? ' ' + a.extra : ''})` };
  });
  // Skills
  out.skills = Object.entries(comp.skills || {}).filter(([, r]) => num(r) > 0).map(([name, r]) => {
    const isClass = out.classSkills.includes(name) || (comp.extraClassSkills || []).includes(name);
    const ab = skillAbility(name);
    let total = num(r) + (out.abilities[ab] == null ? 0 : M(ab)) + (isClass ? 3 : 0);
    total += gear.skill(name) + (bard && (ab === 'str' || ab === 'dex') ? bard.acp : 0) + (bard?.fx.skills[name] || 0); // items, the barding's check penalty and abilities
    if (name === 'Stealth') total += sz.stealth;
    if (name === 'Fly') total += sz.fly;
    total += sumParts(extra.skill?.[name]);
    return { name, ranks: num(r), total, isClass };
  });
  out.skillRanksUsed = out.skills.reduce((n, s) => n + s.ranks, 0);
  out.untrained = untrainedSkills(out, name => [...gearSkillParts(gear, name), ...(extra.skill?.[name] || [])]);
  out.featsUsed = (comp.feats || []).length;
  return out;
}
const plural = n => (n.endsWith('f') ? n.slice(0, -1) + 'ves' : n.endsWith('s') || n.endsWith('sh') || n.endsWith('ch') ? n + 'es' : n + 's');

/** Specials from every progression row up to `level`, with "Ability score increase" counted. */
function specialsUpTo(prog, level) {
  const list = [];
  let increases = 0;
  for (const r of prog.slice(0, level)) {
    for (const s of r.special) {
      if (/ability score increase/i.test(s)) increases++;
      else if (!list.some(x => x.toLowerCase() === s.toLowerCase())) list.push(s[0].toUpperCase() + s.slice(1));
    }
  }
  return { list, increases };
}

/** A gore's damage for the creature's size (Bestiary natural attacks table). */
const GORE = { Fine: '1', Diminutive: '1d2', Tiny: '1d3', Small: '1d4', Medium: '1d6', Large: '1d8', Huge: '2d6', Gargantuan: '2d8', Colossal: '4d6' };

/**
 * Unicorn Charger (Legendary Games), Unicorn Mount: the charger's mount gets a primary gore, Intelligence 6, Sylvan and a glowing horn,
 * and at charger level 3 and every 3 levels after a +2 enhancement bonus to Int, Wis or Cha (the charger's choice, `comp.unicornBoosts`).
 * Null when the owner has no charger levels or the player turned it off for this companion (`comp.unicornMount === 'no'`).
 */
export function unicornMount(comp, chargerLevel, size = 'Large') {
  if (!chargerLevel || comp.unicornMount === 'no') return null;
  const count = Math.floor(chargerLevel / 3);
  const boosts = Array.from({ length: count }, (_, k) => ['int', 'wis', 'cha'].includes(comp.unicornBoosts?.[k]) ? comp.unicornBoosts[k] : '');
  return { chargerLevel, gore: GORE[size] || '1d8', count, boosts };
}

function computeAnimal(comp, levels, data) {
  const auto = animalCompanionLevel(levels);
  const level = Math.max(1, Math.min(20, num(comp.levelOverride) || auto || 1));
  const row = data.progression[level - 1];
  const sp = data.species.find(s => s.name === comp.species) || data.species.find(s => s.name === 'Wolf') || data.species[0];
  const arch = companionArchetype(comp, sp, level, row.hd), am = arch?.mods;
  const advanced = !!sp.advance && level >= sp.advance.level;
  const adv = advanced && !am?.advance ? sp.advance : null; // feytouched and precocious companions take something else instead
  const abilities = { ...sp.abilities };
  if (advanced && am?.advance) for (const [a, d] of Object.entries(am.advance)) if (abilities[a] != null) abilities[a] += d;
  if (am?.minInt) abilities.int = Math.max(abilities.int ?? 0, am.minInt);
  if (am?.undead) { abilities.con = null; abilities.cha = 12; }
  if (adv) for (const [a, d] of Object.entries(adv.abilities || {})) if (abilities[a] != null && d != null) abilities[a] += d;
  abilities.str += row.strDex;
  abilities.dex += row.strDex;
  const { list: standard, increases } = specialsUpTo(data.progression, level);
  const specials = arch ? standard.filter(x => !arch.replaced.has(x.toLowerCase())) : standard;
  (comp.increases || []).slice(0, increases).forEach(a => { if (a && abilities[a] != null) abilities[a] += 1; });
  const attacks = (adv?.attacks?.length ? adv.attacks : sp.attacks).map(a => ({ ...a }));
  const size = adv?.size || sp.size || 'Medium';
  const unicorn = unicornMount(comp, levels['Unicorn Charger'] || 0, size);
  if (unicorn) {
    abilities.int = Math.max(abilities.int ?? 0, 6);
    for (const a of unicorn.boosts) if (a && abilities[a] != null) abilities[a] += 2;
    if (!attacks.some(x => /^gore$/i.test(x.name))) attacks.unshift({ name: 'Gore', count: 1, dice: unicorn.gore, secondary: false });
  }
  // Senses an archetype adds, unless the species already has them
  const base = [sp.specialQualities, adv?.specialQualities].filter(Boolean).join(', ');
  const senses = [...new Set(am?.senses || [])].filter(x => !base.toLowerCase().includes(x.split(' ')[0]));
  let speed = addLandSpeed(sp.speed, am?.landSpeed || 0);
  for (const mv of am?.moves || []) speed = addMove(speed, mv);
  const out = {
    kind: 'animal', level, autoLevel: auto, species: sp, advanced: !!adv, size,
    speed, abilities, archetype: arch, hpAbility: am?.undead ? 'cha' : 'con', bardingTraining: am?.barding || null,
    extra: am ? { init: am.init, cmd: am.cmd, skill: am.skill } : null, hd: row.hd, hdAvg: 4.5, hdDie: 8, bab: row.bab,
    saves: { fort: row.fort, ref: row.ref, will: row.will }, natural: sp.natural + (adv?.natural || 0) + row.natural + (am?.natural || 0) + featCount(comp, 'Improved Natural Armor'),
    attacks, specials, increases, skillRanks: row.skills, featSlots: row.feats, bonusTricks: am?.tricks ? am.tricks(row.tricks) : row.tricks, multiattackSpecial: specials.some(s => /multiattack/i.test(s)),
    qualities: [base, ...senses, ...(am?.qualities || []), unicorn && 'speaks and understands Sylvan, horn sheds light at will (unicorn mount)'].filter(Boolean).join(', '),
    unicorn,
    specialAttacks: [sp.specialAttacks, adv?.specialAttacks, ...(am?.specialAttacks || [])].filter(Boolean).join(', '),
    bonusFeats: [sp.bonusFeat, adv?.bonusFeat, ...(am?.bonusFeats || [])].filter(Boolean).join(', '),
    classSkills: arch ? [...new Set([...ANIMAL_SKILLS, ...arch.classSkills])] : ANIMAL_SKILLS,
  };
  finish(out, comp);
  for (const fn of am?.after || []) out.specialAttacks = [out.specialAttacks, fn(out)].filter(Boolean).join(', ');
  return out;
}

function computeFamiliar(comp, levels, data, master) {
  const auto = familiarLevel(levels);
  const level = Math.max(1, Math.min(20, num(comp.levelOverride) || auto || 1));
  const sp = familiarKinds(data).find(x => x.name === comp.species) || data.species[0];
  // A celestial, entropic, fiendish or resolute template goes on a standard animal familiar (improved kinds are already what they are).
  const tpl = !sp.improved && comp.template ? (data.templates || []).find(t => t.name === comp.template) : null;
  const rows = data.progression.filter(r => r.minLevel <= level);
  const row = rows[rows.length - 1];
  const specials = [];
  for (const r of rows) for (const x of r.special) specials.push(x[0].toUpperCase() + x.slice(1));
  // Template defenses go by Hit Dice, which for a familiar is the master's level.
  const step = tpl && [...tpl.steps].reverse().find(x => x.hd <= level);
  const resist = [sp.resist, ...(tpl ? tpl.resist.split(/,\s*and\s+|,\s*|\s+and\s+/).filter(Boolean).map(t => `${t.toLowerCase()} ${step.resist}`) : [])].filter(Boolean);
  const sr = Math.max(sp.sr || 0, tpl ? Math.floor(crValue(sp.cr)) + (level >= 5 ? 1 : 0) + 5 : 0, level >= 11 ? level + 5 : 0);
  if (sr) specials.push(`Spell resistance ${sr}`);
  const abilities = { ...sp.abilities, int: Math.max(sp.abilities.int ?? 0, row.int) };
  const ranks = master.ranks || {};
  const mBase = master.saves || {};
  const out = {
    kind: 'familiar', level, autoLevel: auto, species: sp, size: sp.size, speed: sp.speed, abilities,
    hd: Math.max(1, level), hdAvg: 4.5, hdDie: 8, hpFixed: Math.floor((master.hp ?? Math.floor(level * 4.5)) / 2),
    bab: master.bab ?? 0,
    // Base saves: the familiar's own (2/2/0) or the master's, whichever is better.
    saves: { fort: Math.max(2, mBase.fort ?? 0), ref: Math.max(2, mBase.ref ?? 0), will: Math.max(0, mBase.will ?? 0) },
    natural: sp.natural + row.natural, attacks: (sp.attacks || []).map(a => ({ ...a })), specials, increases: 0,
    skillRanks: 0, featSlots: 0, finesseAlways: true, multiattackSpecial: false,
    qualities: sp.specialQualities, specialAttacks: [sp.specialAttacks, tpl && `smite ${tpl.smite} 1/day`].filter(Boolean).join(', '),
    bonusFeats: sp.feats.join(', '), classSkills: FAMILIAR_CLASS_SKILLS,
    type: sp.improved ? sp.type : 'magical beast (augmented animal)', template: tpl, sr,
    senses: [sp.senses, tpl && !/darkvision/i.test(sp.senses) && 'darkvision 60 ft.'].filter(Boolean).join(', '),
    defense: { dr: [sp.dr, step?.dr].filter(Boolean).join('; '), resist: resist.join(', '), immune: sp.immune, defensive: sp.defensive, fastHealing: sp.fastHealing || 0 },
    requirements: familiarRequirements(sp, tpl, level, master),
  };
  // The stat block's own feats count too (an imp's Dodge, an elemental's Improved Initiative); a trailing B marks a bonus feat.
  finish(out, { ...comp, feats: [...(comp.feats || []), ...sp.feats.map(f => ({ name: f.replace(/(?<=[a-z])B$/, '') }))] });
  // Skills: the better of the animal's listed bonus or the master's ranks with the familiar's own ability modifier.
  const sz = out.sizeMods;
  const names = [...new Set([...Object.keys(sp.skills), ...Object.keys(ranks).filter(k => num(ranks[k]) > 0)])]
    .filter(n => !n.includes('(') && !/ when | to /.test(n));
  out.skills = names.map(name => {
    const r = num(ranks[name]);
    const ab = skillAbility(name);
    const isClass = FAMILIAR_CLASS_SKILLS.includes(name);
    let own = r > 0 ? r + (out.mods[ab] ?? 0) + (isClass ? 3 : 0) + (sp.racial[name] || 0) : -Infinity;
    if (r > 0 && name === 'Stealth') own += sz.stealth;
    if (r > 0 && name === 'Fly') own += sz.fly;
    const book = sp.skills[name];
    return { name, ranks: r, total: Math.max(book ?? -Infinity, own), isClass, fromMaster: own > (book ?? -Infinity) };
  }).sort((a, b) => a.name.localeCompare(b.name));
  out.skillRanksUsed = 0;
  const gear = companionGear(comp);
  out.untrained = untrainedSkills(out, name => [{ label: 'Racial', value: sp.racial[name] || 0 }, ...gearSkillParts(gear, name)]);
  return out;
}

function computeEidolon(comp, levels, data) {
  const auto = levels.Summoner || 0;
  const level = Math.max(1, Math.min(20, num(comp.levelOverride) || auto || 1));
  const row = data.progression[level - 1];
  const form = data.forms.find(f => f.name === comp.form) || data.forms[0];
  const abilities = { ...form.abilities };
  abilities.str += row.strDex;
  abilities.dex += row.strDex;
  const { list: specials, increases } = specialsUpTo(data.progression, level);
  (comp.increases || []).slice(0, increases).forEach(a => { if (a && abilities[a] != null) abilities[a] += 1; });
  let size = form.size || 'Medium';
  let natural = form.natural + row.natural;
  const attacks = form.attacks.map(a => ({ ...a }));
  const chosen = comp.evolutions || [];
  let spent = 0;
  for (const e of chosen) {
    const def = data.evolutions.find(x => x.name === e.name);
    spent += def ? def.cost : num(e.cost);
    if (e.name === 'Ability Increase' && abilities[e.choice] != null) abilities[e.choice] += 2;
    if (e.name === 'Improved Natural Armor') natural += 2;
    if (e.name === 'Large') { size = 'Large'; abilities.str += 8; abilities.con += 4; abilities.dex -= 2; natural += 2; }
    const atk = EVOLUTION_ATTACKS[e.name];
    if (atk) {
      const existing = attacks.find(a => a.name === atk[0]);
      if (existing && e.name !== 'Claws' && e.name !== 'Tentacle') existing.count += atk[1];
      else attacks.push({ name: atk[0], count: atk[1], dice: atk[2], extra: '', secondary: !!atk[3] });
    }
  }
  for (const e of chosen.filter(x => x.name === 'Improved Damage')) {
    const a = attacks.find(x => x.name === (e.choice || '').toLowerCase()) || attacks[0];
    if (a) a.dice = stepDice(a.dice, 1);
  }
  const steps = SIZE_ORDER.indexOf(size) - SIZE_ORDER.indexOf(form.size || 'Medium');
  if (steps) for (const a of attacks) a.dice = stepDice(a.dice, steps);
  const good = new Set(form.good);
  const out = {
    kind: 'eidolon', level, autoLevel: auto, form, size, speed: form.speed, abilities, hd: row.hd, hdAvg: 5.5, hdDie: 10,
    bab: row.bab, saves: { fort: good.has('fort') ? row.good : row.bad, ref: good.has('ref') ? row.good : row.bad, will: good.has('will') ? row.good : row.bad },
    natural: natural + featCount(comp, 'Improved Natural Armor'), attacks, specials, increases, skillRanks: row.skills, featSlots: row.feats,
    pool: row.pool, spent, maxAttacks: row.maxAttacks, multiattackSpecial: specials.some(s => /multiattack/i.test(s)),
    free: form.free, qualities: '', specialAttacks: '', bonusFeats: '', classSkills: EIDOLON_SKILLS,
  };
  out.attackCount = attacks.reduce((n, a) => n + a.count, 0);
  return finish(out, comp);
}

/** A new companion record of the given kind, with sensible starting choices. */
export function newCompanion(kind, data) {
  const base = { id: Math.random().toString(36).slice(2, 10), kind, name: '', levelOverride: '', increases: [], feats: [], skills: {},
    extraClassSkills: [], hpMisc: 0, acMisc: 0, attackMisc: 0, tricks: '', notes: '', barding: null, items: [] };
  if (kind === 'animal') return { ...base, name: 'Animal companion', species: 'Wolf', archetype: '', archChoice: '' };
  if (kind === 'eidolon') return { ...base, name: 'Eidolon', form: data?.eidolon?.forms?.[0]?.name || 'Biped', evolutions: [] };
  if (kind === 'familiar') return { ...base, name: 'Familiar', species: data?.familiar?.species?.[0]?.name || 'Cat', template: '' };
  return { ...base, name: 'Companion', statblock: '' };
}
