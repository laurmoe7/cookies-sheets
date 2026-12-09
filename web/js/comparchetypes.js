// Animal companion archetypes (Ultimate Wilderness, Animal Archive, Wilderness Origins, Plane-Hopper's Handbook, Legendary Cavaliers):
// what each one swaps out of the standard companion and the numbers it changes. Pure and tested; computeAnimal (companions.js) applies
// the result. A companion keeps its archetype by name in `comp.archetype` and the archetype's one choice (terrain, energy, element) in
// `comp.archChoice`. Levels are the master's effective druid level, as everywhere else on the companion.

const UW = 'Ultimate Wilderness', WO = 'Wilderness Origins';
const SS = 'share spells', EV = 'evasion', DV = 'devotion', MA = 'multiattack', IE = 'improved evasion';
const NOT_QUITE = 'Handle Animal DCs are 5 higher, as for a non-animal with Int 1 or 2';
const ADVANCE = 0; // a feature that comes at the level the species advances (4th or 7th)
const half = n => Math.floor(n / 2);
const has = (comp, feat) => (comp.feats || []).some(x => (x.name || '').toLowerCase() === feat.toLowerCase());

/** One feature: the level it comes at, the standard abilities it replaces, what it does, and optionally `now(ctx)`: its value today. */
const f = (name, level, replaces, text, now) => ({ name, level, replaces, text, now });

const TERRAINS = ['Cold', 'Desert', 'Forest', 'Jungle', 'Mountains', 'Plains', 'Swamp', 'Underground', 'Urban', 'Water'];
const SELECTION = { Cold: 'cold', Desert: 'fire', Mountains: 'electricity', Plains: 'electricity', Water: 'acid', Underground: 'acid' };
const MASTER_MOVE = { Jungle: 'climb', Mountains: 'climb', Swamp: 'swim', Water: 'swim', Underground: 'burrow' };
const favored = level => 1 + (level >= 8) + (level >= 13) + (level >= 18);
const draconicResist = level => (level >= 15 ? 20 : level >= 6 ? 10 : 5);
const bardingSteps = level => (level >= 3 ? 1 + Math.floor((level - 3) / 6) : 0);
const verdantSave = level => (level >= 15 ? 4 : level >= 6 ? 3 : level >= 3 ? 2 : 1);

/**
 * Every archetype. `apply(m, ctx)` writes the numbers into the mods `m` (see blankMods); ctx is {level, hd, choice, comp, sp}.
 * `choice` is the one pick the archetype asks for; `requires(sp)` returns why a species does not qualify.
 */
export const COMPANION_ARCHETYPES = [
  { name: 'Aberrant', source: UW, notes: [NOT_QUITE], classSkills: ['Escape Artist', 'Intimidate'],
    features: [
      f('Aberrant sight', 1, [SS], 'Darkvision 60 ft.'),
      f('Alien mind', 6, [DV], 'Immune to mind-affecting effects that specifically target animals (such as charm animal). Anyone who tries one on it takes 1d4 Wisdom damage (Will DC 20 half).'),
      f('Fluid bones', 9, [MA], 'Compression (squeezes through small spaces without penalty). Also replaces the +2 natural armor a companion gains at 9th level.'),
    ],
    apply(m, { level }) { m.senses.push('darkvision 60 ft.'); if (level >= 9) m.natural -= 2; } },
  { name: 'Ambusher', source: UW,
    features: [
      f('Camouflage', 1, [SS, IE], '+4 racial bonus on Stealth in its natural environment. At 15th level it can hide there without cover or concealment.'),
      f('Cunning ambusher', 3, [EV, DV, MA], 'Uncanny dodge at 3rd level. At 6th, +2 racial bonus on initiative, and foes are always flat-footed against it in a surprise round. At 9th, +2 morale bonus on attack and damage rolls in a surprise round.'),
    ],
    apply(m, { level }) { if (level >= 6) m.init.push({ label: 'Cunning ambusher (racial)', value: 2 }); } },
  { name: 'Apex Species', source: WO, choice: { label: 'Terrain', options: TERRAINS },
    features: [
      f('Native environment', 1, [SS], 'Bonus equal to half its level on checks and saves against the natural hazards of its terrain.', ({ level }) => `+${half(level)}`),
      f('Favored terrain', 3, [EV], 'The ranger’s favored terrain bonus in its terrain: +1, rising by 1 at 8th, 13th and 18th level.', ({ level }) => `+${favored(level)}`),
      f('Natural selection', 6, [DV, IE], 'By terrain. Cold, desert, mountains, plains, water or underground: resistance 5 to cold, fire, electricity, electricity, acid or acid (15 at 15th level). Forest or jungle: +1 dodge bonus to CMD (+3 at 15th). Swamp or urban: +4 racial bonus on saves against disease and poison (immune at 15th).'),
      f('Master of the wild', 9, [MA], 'By terrain. Cold: sees through weather. Desert: +4 morale bonus on Will saves against illusions. Forest or urban: Skill Focus (Stealth). Jungle or mountains: climb speed. Plains: +10 ft. land speed. Swamp or water: swim speed. Underground: burrow speed. A new speed is half its land speed; one it already has grows by 10 ft.'),
    ],
    apply(m, { level, choice }) {
      if (level >= 6) {
        const big = level >= 15;
        if (SELECTION[choice]) m.qualities.push(`resist ${SELECTION[choice]} ${big ? 15 : 5}`);
        else if (choice === 'Forest' || choice === 'Jungle') m.cmd.push({ label: 'Natural selection (dodge)', value: big ? 3 : 1 });
        else if (choice) m.qualities.push(big ? 'immune to disease and poison' : '+4 on saves vs. disease and poison');
      }
      if (level >= 9) {
        if (MASTER_MOVE[choice]) m.moves.push({ mode: MASTER_MOVE[choice] });
        else if (choice === 'Plains') m.landSpeed += 10;
        else if (choice === 'Forest' || choice === 'Urban') m.bonusFeats.push('Skill Focus (Stealth)');
        else if (choice === 'Cold') m.qualities.push('sees through weather');
        else if (choice === 'Desert') m.qualities.push('+4 on Will saves vs. illusions');
      }
    } },
  { name: 'Augmented', source: UW, notes: [NOT_QUITE],
    features: [
      f('Augmented body', 1, [], 'Positive energy heals it for only half as much, and effects that heal constructs heal it for half.'),
      f('Augmented sight', 1, [SS], 'Low-light vision and darkvision 60 ft.'),
      f('Constructed form', 6, [DV], '+4 morale bonus on Fortitude saves against effects that cannot affect objects or constructs. Half damage from bleed. Effects that target constructs can affect it.'),
    ],
    apply(m) { m.senses.push('low-light vision', 'darkvision 60 ft.'); } },
  { name: 'Auspice', source: UW, notes: ['Its alignment may be the neutral alignment closest to its deity’s (CN, LN, NE or NG) instead of neutral'],
    features: [
      f('Auspicious boon', 1, [SS, EV], 'Guidance at will as a spell-like ability (a full-round action). At 3rd level, one 1st-level domain power from one of its deity’s domains, once per day.'),
      f('Aligned strike', 15, [IE], 'Its attacks count as its alignment for overcoming damage reduction (not if it is neutral).'),
    ] },
  { name: 'Bodyguard', source: UW, feats: ['Bodyguard', 'Combat Patrol', 'Heroic Defiance', 'Heroic Recovery', 'In Harm’s Way'],
    features: [
      f('Shared vigilance', 1, [SS], 'While they are adjacent, the companion and its master each have Alertness as a bonus feat.'),
      f('Tenacious guardian', 3, [EV], 'Always acts in a surprise round (flat-footed until it does). Beside its master it stays conscious and staggered below 0 hit points, losing 1 a round, with a +2 morale bonus on attacks, saves and skill checks. It dies at negative hit points equal to its Constitution plus its master’s level.'),
      f('Uncanny dodge', 9, [MA], 'As the rogue ability.'),
      f('Greater tenacity', 15, [IE], 'Below 0 hit points the morale bonus is +4, it is immune to fear and gains temporary hit points equal to its master’s level (20 at most). It dies at negative hit points equal to twice its Constitution plus its master’s level.'),
    ] },
  { name: 'Bully', source: UW, feats: ['Greater Bull Rush', 'Greater Overrun', 'Greater Reposition', 'Greater Trip', 'Improved Reposition', 'Improved Trip'],
    features: [
      f('Bully feats', 1, [SS], 'Can take the bully’s extra feats, and Power Attack counts as Combat Expertise for their prerequisites.'),
      f('Bullying thrill', 9, [MA], 'After a successful bull rush, overrun, reposition or trip: +2 morale bonus on attack and damage rolls until the end of its next turn.'),
    ] },
  { name: 'Charger', source: 'Animal Archive', classSkills: ['Intimidate'], feats: ['Charge Through', 'Greater Overrun', 'Improved Great Fortitude', 'Improved Iron Will'],
    features: [
      f('Mounted challenge', 1, [SS], 'Ridden by a cavalier, it shares half the bonuses and penalties of the cavalier’s challenge. It learns only half the usual bonus tricks.'),
      f('Barding training', 3, [EV, MA], 'Barding’s armor check penalty is 1 lower and its maximum Dexterity bonus 1 higher, each improving by 1 at 9th and 15th level. Medium barding or a medium load does not slow it; from 9th level neither does heavy.', ({ level }) => `${bardingSteps(level)}`),
      f('Indefatigable', 6, [DV], 'Immune to fatigue.'),
      f('Stalwart steed', 15, [IE], 'A successful Fortitude or Will save against an effect with a partial effect on a save negates it instead.'),
    ],
    apply(m, { level }) {
      m.tricks = n => half(n);
      if (level >= 3) m.barding = { steps: bardingSteps(level), heavy: level >= 9 };
      if (level >= 6) m.qualities.push('immune to fatigue');
    } },
  { name: 'Daredevil', source: UW,
    features: [
      f('Artful acrobat', 1, [SS], 'Competence bonus on Acrobatics checks equal to half its Hit Dice.', ({ hd }) => `+${half(hd)}`),
      f('Uncanny dodge', 6, [DV], 'Mobility as a bonus feat, without its prerequisites (Spring Attack if it already has Mobility).'),
      f('Devil may care', 9, [MA], 'Cannot be flanked.'),
    ],
    apply(m, { level, hd, comp }) {
      m.skill.Acrobatics = [{ label: 'Artful acrobat (competence)', value: half(hd) }];
      if (level >= 6) m.bonusFeats.push(has(comp, 'Mobility') ? 'Spring Attack' : 'Mobility');
    } },
  { name: 'Deathtouched', source: UW, classSkills: ['Intimidate'], notes: [NOT_QUITE, 'Does not count as an animal for an undead’s unnatural aura'],
    features: [
      f('Dead sight', 1, [SS], 'Darkvision 60 ft.'),
      f('Negative energy affinity', 1, [], 'Positive energy harms it and negative energy heals it, as if it were undead.'),
      f('One foot in the grave', 6, [DV], '+4 morale bonus on Fortitude saves against effects that cannot affect objects or undead. Half damage from bleed. Effects that target undead can affect it.'),
    ],
    apply(m) { m.senses.push('darkvision 60 ft.'); m.qualities.push('negative energy affinity'); } },
  { name: 'Draconic', source: UW, classSkills: ['Intimidate'], notes: [NOT_QUITE], choice: { label: 'Energy', options: ['Acid', 'Cold', 'Electricity', 'Fire'] },
    features: [
      f('Draconic sight', 1, [SS], 'Low-light vision and darkvision 60 ft.'),
      f('Draconic resistance', 3, [EV], 'Resistance 5 to its energy type and a +2 racial bonus on saves against paralysis and sleep.'),
      f('Improved draconic resistance', 6, [DV], 'Immune to paralysis and sleep. The resistance is 10, and 20 from 15th level.'),
      f('Breath weapon', 9, [MA, IE], 'Once per day, a 30-ft. cone or 60-ft. line (chosen once) of its energy: 1d6 per Hit Die, Reflex half, DC 10 + half its Hit Dice + its Con modifier. Three times per day at 15th level, 1d4 rounds apart.'),
    ],
    apply(m, { level, hd, choice }) {
      const e = (choice || 'energy').toLowerCase();
      m.senses.push('low-light vision', 'darkvision 60 ft.');
      if (level >= 3) m.qualities.push(`resist ${e} ${draconicResist(level)}`, level >= 6 ? 'immune to paralysis and sleep' : '+2 on saves vs. paralysis and sleep');
      if (level >= 9) m.after.push(out => `breath weapon (${level >= 15 ? 3 : 1}/day, 30-ft. cone or 60-ft. line, ${hd}d6 ${e}, Reflex DC ${10 + half(hd) + (out.mods.con || 0)} half)`);
    } },
  { name: 'Elemental', source: 'Plane-Hopper’s Handbook', choice: { label: 'Element', options: ['Air', 'Earth', 'Fire', 'Water'] },
    features: [
      f('Elemental type', 1, [], 'Gains the subtype of its element.'),
      f('Lesser elemental manifestation', 2, [EV, IE], 'Air: ranged attacks against it have a 20% miss chance. Earth: DR 1/adamantine, 1 more per 4 levels. Fire: sees through fire, fog and smoke, and Nimble Moves as a bonus feat. Water: breathes water, swim speed 20 ft. (+10 ft. if it already swims) and a +2 dodge bonus to AC against attacks of opportunity.'),
      f('Greater elemental manifestation', 9, [MA], 'Air: fly speed 20 ft. (good), or one step better maneuverability if it already flies. Earth: natural attacks count as adamantine, cold iron and silver. Fire: one natural attack deals 1d6 fire damage more per 5 Hit Dice. Water: one natural attack gains push (10 ft.).'),
    ],
    apply(m, { level, hd, choice }) {
      if (choice) m.qualities.push(`${choice.toLowerCase()} subtype`);
      if (level >= 2) {
        if (choice === 'Air') m.qualities.push('20% miss chance vs. ranged attacks');
        if (choice === 'Earth') m.qualities.push(`DR ${1 + Math.floor(level / 4)}/adamantine`);
        if (choice === 'Fire') { m.qualities.push('sees through fire, fog and smoke'); m.bonusFeats.push('Nimble Moves'); }
        if (choice === 'Water') { m.qualities.push('breathes water', '+2 dodge AC vs. attacks of opportunity'); m.moves.push({ mode: 'swim', feet: 20 }); }
      }
      if (level >= 9) {
        if (choice === 'Air') m.moves.push({ mode: 'fly', feet: 20, note: 'good', better: true });
        if (choice === 'Earth') m.specialAttacks.push('natural attacks count as adamantine, cold iron and silver');
        if (choice === 'Fire') m.specialAttacks.push(`one natural attack +${Math.max(1, Math.floor(hd / 5))}d6 fire`);
        if (choice === 'Water') m.specialAttacks.push('one natural attack has push (10 ft.)');
      }
    } },
  { name: 'Feytouched', source: UW, classSkills: ['Perform'], notes: [NOT_QUITE],
    requires: sp => (['Fine', 'Diminutive', 'Tiny', 'Small'].includes(sp.size) ? '' : 'A feytouched companion must start Small or smaller.'),
    features: [
      f('Small but fierce', ADVANCE, [], 'At the level its kind would advance (4th or 7th) it stays the same size and instead gains +2 Strength, Dexterity and Constitution.'),
      f('Fey magic', 1, [SS, MA], 'Dancing lights at will (a full-round action). From 3rd level, beside its master, it can ready an action so the master spends a spell slot to cast faerie fire (1st), glitterdust (2nd), deep slumber (3rd), major image (4th), confusion (5th), feeblemind (7th) or mislead (8th), each once per day.'),
      f('Iron bane', 3, [EV, DV, IE], 'DR 1/cold iron, 1 more per 3 levels after 3rd. Anyone holding or wearing cold iron takes −10 on Handle Animal checks with it.', ({ level }) => `DR ${1 + Math.floor((level - 3) / 3)}`),
    ],
    apply(m, { level }) {
      m.advance = { str: 2, dex: 2, con: 2 };
      if (level >= 3) m.qualities.push(`DR ${1 + Math.floor((level - 3) / 3)}/cold iron`);
    } },
  { name: 'Precocious', source: UW,
    features: [
      f('Expanded tricks', 3, [EV, IE], 'Twice the usual bonus tricks (a hunter’s companion cannot spend the extra ones on hunter tricks). From 15th level, pushing it to do a trick it does not know is DC 15 instead of 25.'),
      f('Perspicacious mind', ADVANCE, [], 'At the level its kind would advance (4th or 7th) it does not; instead it gains +2 Intelligence and +4 Wisdom and Charisma.'),
    ],
    apply(m, { level }) {
      if (level >= 3) m.tricks = n => n * 2;
      m.advance = { int: 2, wis: 4, cha: 4 };
    } },
  { name: 'Racer', source: UW, feats: ['Acrobatic Steps', 'Charge Through', 'Improved Lightning Reflexes', 'Lightning Stance', 'Nimble Moves', 'Wind Stance'],
    features: [
      f('Fast movement', 1, [SS], '+10 ft. land speed while it wears no armor and carries no more than a light load.'),
      f('Sprint', 6, [DV], 'Once per hour it moves at 10 times its speed when it charges or runs.'),
    ],
    apply(m, { comp }) { if (!(comp.barding && comp.barding.equipped !== false)) m.landSpeed += 10; } },
  { name: 'Totem Guide', source: UW, notes: ['If it dies, its replacement must be a totem guide of the same kind'],
    features: [
      f('Spiritual guidance', 3, [EV], 'Guidance at will on itself or its master (a full-round action). Beside it, the master can spend a spell slot to cast detect animals or plants (1st), augury (2nd), helping hand (3rd), divination (4th), commune with nature (5th) or find the path (6th), with the guide as the divine focus.'),
      f('Beast speech', 6, [DV], 'Speaks with its master as if they shared a language, and with animals of its own kind.'),
      f('Eldritch claws', 9, [MA], 'Eldritch Claws as a bonus feat.'),
      f('Ghost guardian', 15, [IE], 'Its natural weapons deal full damage to incorporeal creatures and its natural armor counts against incorporeal touch attacks. It can never become undead.'),
    ],
    apply(m, { level }) { if (level >= 9) m.bonusFeats.push('Eldritch Claws'); } },
  { name: 'Tracker', source: UW, classSkills: ['Survival'],
    requires: sp => (/scent/i.test(sp.specialQualities || '') ? '' : 'A tracker must have the scent ability.'),
    features: [
      f('Expert tracker', 1, [SS, DV], 'Competence bonus on Survival checks to track by scent equal to half its Hit Dice. From 6th level it tracks at full speed without penalty, and at up to twice its speed at −10 instead of −20.', ({ hd }) => `+${half(hd)}`),
    ] },
  { name: 'Undead Companion', source: 'Legendary Cavaliers', classSkills: ['Intimidate'], notes: ['Only its master can handle it, as an animal but at −5 on Handle Animal'],
    features: [
      f('Undead physiology', 1, [SS], 'It is undead: darkvision 60 ft. and the undead immunities, no Constitution score (Charisma serves for hit points and Fortitude saves) and Charisma 12. It keeps its Hit Dice, base attack bonus, saves, skills and tricks.'),
      f('Unnatural healing', 2, [EV, IE], 'Regains 1 hit point per minute, and 1 per round from 15th level. It is still destroyed at 0 hit points.'),
      f('Deathless', 6, [DV], 'An hour after it is destroyed it returns at 1 hit point, unless positive energy destroyed it, it fell inside bless or hallow, or holy water is sprinkled on its remains.'),
    ],
    apply(m, { level }) {
      m.undead = true;
      m.senses.push('darkvision 60 ft.');
      m.qualities.push('undead traits');
      if (level >= 2) m.qualities.push(level >= 15 ? 'unnatural healing 1/round' : 'unnatural healing 1/minute');
    } },
  { name: 'Unexpected Intellectual', source: WO,
    requires: sp => (sp.abilities?.int == null ? '' : 'Only a vermin companion can be an unexpected intellectual.'),
    features: [f('Genius that creeps and crawls', 1, [SS], 'Intelligence 2: it is no longer mindless and can learn skills, feats and tricks.')],
    apply(m) { m.minInt = 2; } },
  { name: 'Verdant', source: UW, notes: [NOT_QUITE],
    features: [
      f('Photosynthesis', 1, [], 'Needs no food on a day it spends 8 hours in sunlight.'),
      f('Verdant resistance', 1, [SS, EV, DV, IE], 'Racial bonus on saves against mind-affecting effects, paralysis, poison, polymorph, sleep and stunning: +1, then +2 at 3rd level, +3 at 6th and +4 at 15th. From 6th level it can root itself as a swift action: it cannot move, and gains +4 CMD against being moved or knocked down.', ({ level }) => `+${verdantSave(level)}`),
    ],
    apply(m, { level }) { m.qualities.push(`+${verdantSave(level)} on saves vs. mind-affecting, paralysis, poison, polymorph, sleep and stunning`); } },
  { name: 'Wrecker', source: UW, feats: ['Improved Sunder', 'Greater Sunder'],
    features: [f('Destructive wrecker', 1, [SS, MA], 'Its natural attacks ignore the first 5 points of an object’s hardness. From 9th level they count as adamantine against a construct’s damage reduction.')],
    apply(m, { level }) { m.specialAttacks.push(level >= 9 ? 'ignores 5 hardness, adamantine vs. constructs' : 'ignores 5 hardness'); } },
];

export const companionArchetypeDef = name => COMPANION_ARCHETYPES.find(a => a.name === name) || null;

const blankMods = () => ({
  natural: 0, landSpeed: 0, moves: [], // natural armor, land speed in feet, other movement [{mode, feet?, note?, better?}]
  init: [], cmd: [], skill: {}, // parts [{label, value}]; skill is by skill name
  senses: [], qualities: [], specialAttacks: [], bonusFeats: [],
  tricks: null, // n => bonus tricks
  advance: null, // {ability: +n} taken in place of the species' own advancement
  barding: null, // {steps, heavy}: Barding Training
  undead: false, minInt: 0,
  after: [], // out => a special attack whose numbers need the finished stat block
});

/**
 * The companion's archetype worked out for its level: null without one, else
 * {name, source, def, choice, features: [{name, level, text, replaces, gained, now}], replaced: Set of the standard abilities it has swapped
 * out so far (lower case), classSkills, notes, feats, warnings, mods}.
 */
export function companionArchetype(comp, sp, level, hd) {
  const def = companionArchetypeDef(comp.archetype);
  if (!def) return null;
  const choice = def.choice?.options.includes(comp.archChoice) ? comp.archChoice : '';
  const ctx = { level, hd, choice, comp, sp };
  const features = def.features.map(x => {
    const lv = x.level || sp.advance?.level || 4;
    return { name: x.name, level: lv, text: x.text, replaces: x.replaces, gained: level >= lv, now: level >= lv && x.now ? x.now(ctx) : '' };
  });
  // An ability is gone from the level the companion would have had it, whenever its replacement arrives.
  const replaced = new Set(def.features.flatMap(x => x.replaces));
  const mods = blankMods();
  def.apply?.(mods, ctx);
  const warnings = [def.requires?.(sp), def.choice && !choice ? `Choose its ${def.choice.label.toLowerCase()}.` : ''].filter(Boolean);
  return { name: def.name, source: def.source, def, choice, features, replaced, classSkills: def.classSkills || [], notes: def.notes || [],
    feats: def.feats || [], warnings, mods };
}

/** A speed line ("40 ft., swim 20 ft.") with feet added to the land speed. A creature with no land speed is left alone. */
export function addLandSpeed(speed, feet) {
  return feet ? String(speed || '').replace(/^(\d+)/, n => String(+n + feet)) : speed;
}

/**
 * A speed line with another way of moving: 10 ft. faster if it already has it, else `feet` (or half the land speed, in 5-ft. steps).
 * `better` means a creature that already has the mode keeps its speed (the air companion's maneuverability improves instead).
 */
export function addMove(speed, { mode, feet, note, better }) {
  const s = String(speed || '');
  const re = new RegExp(`\\b(${mode}) (\\d+)`, 'i');
  if (re.test(s)) return better ? s : s.replace(re, (_, w, n) => `${w} ${+n + 10}`);
  const land = +(s.match(/^(\d+)/)?.[1] || 0);
  const ft = feet || Math.floor(land / 2 / 5) * 5;
  return ft ? `${s}${s ? ', ' : ''}${mode} ${ft} ft.${note ? ` (${note})` : ''}` : s;
}
