import { ABILITIES, SKILLS } from './data.js';
import { suggestEffects } from './itemfx.js';
import { standardArmor } from './magicgear.js';
import { normalizePages } from './custompages.js';

export const MODEL_VERSION = 4; // 2: a prepared spell's "prepared" count is what is left to cast (casting uses one, resting gives them back)
// 3: items saved with no bonuses get the ones suggestEffects now knows (skill items, belts and headbands for several abilities)
// 4: +N armor and shields are masterwork (the check penalty 1 lower); saved ones whose penalty is still the standard armor's get `mw`

export function newCharacter() {
  const abilities = {};
  for (const a of ABILITIES) abilities[a] = { base: 10, enh: 0, misc: 0, temp: 0, damage: 0, drain: 0 };
  return {
    version: MODEL_VERSION,
    id: null,
    name: 'New Character',
    player: '', alignment: 'N', deity: '', gender: '', age: '', height: '', weight: '', hair: '', eyes: '',
    homeland: '', languages: 'Common', xpTrack: 'medium', xp: 0,
    race: 'Human', raceChoice: 'str', customRace: { name: '', mods: {}, size: 'Medium', speed: 30 },
    favoredClass: '',
    retired: null, // in the graveyard: {status: 'dead' | 'retired', date: 'YYYY-MM-DD', note} (Characters page); null = still adventuring
    abilities,
    abilityRolls: null, // scores rolled at creation, kept so the table can see them: see statroll.js; null = point buy or typed in
    levelUps: [], // {cls, hp, fcb, fcbNote, abilityIncrease, feats:[], ranks:{skillKey:n}, spells:[], features}
    archetypes: {}, // {Class: [archetype data from features.bakeArchetype]}
    mercies: null, // a paladin's mercies by name (mercy.js); null = not chosen on the sheet yet, so the level-up notes are read
    grantChoices: {}, // {Class: [{kind, name}]}: domains, bloodline, mystery, patron or spirit; their spells are on the Spells tab (grants.js)
    drawbackRule: 'optional', // 'optional' (the book: a drawback gives a 3rd trait) or 'perTrait' (house rule: one drawback per trait); traits.js
    portrait: '', // data URL, large picture on the Overview tab
    portraitSrc: '', avatarSrc: '', // the uncropped pictures, kept so they can be recentered
    doll: '', dollSrc: '', // the picture in the middle of the Inventory tab's paper doll (blank = use the portrait)
    avatar: '',   // data URL, small picture beside the name in the top bar
    summons: [], // tracked Summon Monster / Nature's Ally creatures (top of the Companions tab)
    companions: [], // animal companions, eidolons, familiars (see companions.js)
    hp: { current: null, temp: 0, nonlethal: 0, misc: 0 },
    ac: { natural: 0, deflection: 0, dodge: 0, misc: 0, totalMisc: 0, touchMisc: 0, flatMisc: 0 }, // misc: untyped bonus to all of them; the *Misc: an adjustment to that one number (CMD's is cmdMisc)
    saveMisc: { fort: 0, ref: 0, will: 0 },
    initMisc: 0, speedMisc: 0, cmbMisc: 0, cmdMisc: 0,
    defenses: { dr: '', sr: '', resist: '', immune: '' },
    armor: [],
    weapons: [],
    skills: SKILLS.map(s => ({ name: s.name, sub: '', ranks: 0, misc: 0, classSkill: false, notes: '' })),
    feats: [], traits: [], specials: [],
    modifiers: [],
    gear: [], money: { pp: 0, gp: 0, sp: 0, cp: 0, custom: [] }, // custom: [{name, amount}] other currencies
    spellbooks: {},
    spellLikes: [], // spell-like abilities: {id?, name, school, summary, notes, level, perDay ('' = at will), used, cl ('' = character level), ability}
    resources: {}, // current points in class pools by id (arcane reservoir...); absent = full for the day
    resourceAdj: {}, // the player's changes to those pools by id: {max, start} extra capacity and extra points at the start of the day
    trackers: [], // the player's own counters {name, max, cur}
    bio: '', // the character's biography (Biography tab)
    story: '', // the plot so far (Notes tab, Story)
    notes: '', // general notes (Notes tab)
    noEncumbrance: false, // true: carried weight is still added up, but the load never slows or penalizes the character
    sessions: [], // {date, name, notes}: the session log on the Notes tab
    npcs: [], // {name, role, attitude, where, notes}
    quests: [], // {name, done, notes}
    lore: [], // {name, kind, notes}: places, factions, items
    quickNotes: '', // the Notes box at the bottom of the Overview tab
    customPages: [], // the player's own pages for a campaign's house rules (Custom tab): {name, text, entries: [{name, tag, notes, perDay, used}]}; custompages.js
    itemBoxKeep: [], // 'item|target' pairs already settled when asked whether a worn item's bonus was also typed in a box (kept, or taken out): not asked again (views/itemboxes.js)
  };
}

export function skillKey(s) {
  return s.sub ? `${s.name} (${s.sub})` : s.name;
}

const STRING_LISTS = new Set(['itemBoxKeep']); // the lists in the save that hold text rather than objects

export function migrate(c) {
  const base = newCharacter();
  const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
  for (const k of Object.keys(base)) {
    if (c[k] === undefined) c[k] = base[k];
    // A damaged or hand-edited file: a list or a group of fields that is null or the wrong kind would stop the sheet opening at all.
    else if (Array.isArray(base[k])) c[k] = !Array.isArray(c[k]) ? base[k] : c[k].filter(STRING_LISTS.has(k) ? x => typeof x === 'string' : isObj); // lists hold objects, except these
    else if (isObj(base[k]) && !isObj(c[k])) c[k] = base[k];
  }
  for (const k of ['hp', 'ac', 'saveMisc', 'defenses', 'customRace']) c[k] = { ...base[k], ...c[k] };
  for (const a of ABILITIES) c.abilities[a] = { ...base.abilities[a], ...(isObj(c.abilities[a]) ? c.abilities[a] : {}) };
  // Archetypes used to be free text ("Acrobat, Scout"); keep the names so they can be looked up again.
  for (const [cls, v] of Object.entries(c.archetypes || {})) {
    if (typeof v === 'string') c.archetypes[cls] = v.split(',').map(n => ({ name: n.trim() })).filter(x => x.name);
  }
  // Weapons, armor and gear saved before enchantments, materials and the paper doll lack their fields; code reads them as "none", this makes them explicit.
  for (const w of c.weapons || []) { w.mw ??= false; w.material ??= ''; w.improvedCritical ??= false; w.fx ||= []; w.slot ??= ''; }
  for (const a of c.armor || []) { a.mw ??= false; a.material ??= ''; a.fx ||= []; }
  for (const g of c.gear || []) { g.slot ??= ''; g.hint ??= ''; g.effects ||= []; g.charges ??= null; } // charges: see charges.js
  for (const w of c.weapons || []) w.dmgAbility ??= ''; // which ability adds to damage ('' = Strength; none for ranged weapons)
  for (const s of c.skills || []) s.notes ??= ''; // a note on each skill (Skills tab)
  normalizePages(c); // a page with no list of entries, or an entry missing a field
  c.money = { ...base.money, ...(c.money || {}) };
  if (!Array.isArray(c.money.custom)) c.money.custom = [];
  // Version 1 kept the day's total in "prepared" and counted casts separately; now "prepared" is what is left, so take the casts off once.
  if ((c.version || 1) < 2) {
    for (const book of Object.values(c.spellbooks || {})) {
      for (const s of book.spells || []) s.prepared = Math.max(0, (parseFloat(s.prepared) || 0) - (parseFloat(s.cast) || 0));
    }
  }
  // Items saved before their names were known carry no bonuses; give them the ones the name now says (an imported cloak of elvenkind)
  if ((c.version || 1) < 3) for (const g of c.gear || []) if (!g.effects.length) g.effects = suggestEffects(g.name);
  // Magic armor is masterwork. Before version 4 a +N set in the app did not tick masterwork, so +1 full plate kept the plain −6; tick it
  // when the penalty is still the standard armor's. A penalty typed in already lowered (−5) stays as it is.
  if ((c.version || 1) < 4) for (const a of c.armor || []) {
    const std = standardArmor(a.tpl || a.name);
    if ((parseFloat(a.enh) || 0) > 0 && !a.mw && std && std.acp && Math.abs(parseFloat(a.acp) || 0) === Math.abs(std.acp)) a.mw = true;
  }
  // A save made by a newer build keeps its number, so an older build opening it does not stamp it as its own and re-run steps later.
  // Buffs saved before these effects existed: Haste's extra attack, and Power Attack's x1.5 two-handed damage.
  for (const m of c.modifiers || []) {
    if (m.name === 'Haste' && !(m.effects || []).some(e => e.target === 'extraAttack')) (m.effects ||= []).push({ target: 'extraAttack', value: 1, type: 'untyped' });
    if (m.name === 'Power Attack') for (const e of m.effects || []) if (e.target === 'meleeDamage' && e.scale === undefined) e.scale = true;
  }
  c.version = Math.max(c.version || 1, MODEL_VERSION);
  return c;
}
