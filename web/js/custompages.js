// The player's own pages (the sheet's Custom tab), for a campaign's house rules and homebrew: mythic powers, sanity, boons, hero points.
// Pure, no DOM; the tab is views/custompages.js. Saved in `c.customPages`:
//   [{name, text, stats: [{name, cur, max, rest}], entries: [{kind, name, tag, notes, roll, perDay, used, rest, qty, weight, value, level}]}]
// `text` is the page's free notes. A stat is an attribute as on a Roll20 sheet: a named number, with a maximum when `max` is not ''
// (`rest`: a night's rest fills it back up). An entry is one box; its `kind` (KINDS: ability, item, spell, feat, note) says which fields
// it shows. `tag` is a short label of the player's own ("Mythic", "Swift action", a spell's school, an item's slot), `perDay` its uses
// or charges ('' or 0 = not counted), `used` how many are spent, and `rest` whether a night's rest gives them back (an item's charges
// do not, unless ticked). Items also have `qty`, `weight` (each, in lb) and `value` (text); spells a `level`.
// `roll` is its dice, one or more formulas apart by ';': "Attack: 1d20+@{str}+@{Tier}; Damage: 2d6+@{level}/2". @{name} is an attribute
// of any page (@{name|max} its maximum) or a number of the sheet (rollVars), as in a Roll20 macro; arithmetic() does the sums.

import { parseDice } from './dice.js';

const num = v => parseFloat(v) || 0;
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);

export const blankPage = (name = '') => ({ name, text: '', stats: [], entries: [] });
/** The kinds of box a page can hold, in the order their sections are shown. `counted`: what its uses are called; `item` and `level`: the extra fields. */
export const KINDS = [
  { key: 'ability', name: 'Ability', plural: 'Abilities', tag: 'Label', counted: 'Uses', hint: 'What it does' },
  { key: 'item', name: 'Item', plural: 'Items', tag: 'Slot or type', counted: 'Charges', item: true, hint: 'What it is and what it does' },
  { key: 'spell', name: 'Spell', plural: 'Spells', tag: 'School', counted: 'Uses', level: true, hint: 'Casting time, range, duration, what it does' },
  { key: 'feat', name: 'Feat or trait', plural: 'Feats & traits', tag: 'Type', counted: 'Uses', hint: 'Its benefit' },
  { key: 'note', name: 'Note', plural: 'Notes & rules', plain: true, hint: 'A house rule, a reminder, anything' },
];
/** The kind of an entry; one saved before kinds existed, or with a kind this build does not know, is an ability. */
export const kindOf = e => KINDS.find(k => k.key === e?.kind) || KINDS[0];

export const blankEntry = (kind = 'ability') => ({ kind: kindOf({ kind }).key, name: '', tag: '', notes: '', roll: '', perDay: '', used: 0, rest: kind !== 'item', qty: 1, weight: '', value: '', level: '' });

/** What a page's items weigh together, in lb: each one's weight times how many there are. */
export const itemsWeight = p => Math.round((p?.entries || []).filter(e => kindOf(e).item).reduce((t, e) => t + num(e.weight) * Math.max(0, num(e.qty)), 0) * 100) / 100;
export const blankStat = () => ({ name: '', cur: 0, max: '', rest: false });

/** The uses a day an entry has; 0 = it is not counted. */
export const usesMax = e => Math.max(0, Math.floor(num(e?.perDay)));

/** How many uses are left today (never below 0, never above the maximum). */
export const usesLeft = e => Math.max(0, usesMax(e) - Math.max(0, Math.floor(num(e?.used))));

/** Spends `n` uses (a negative `n` gives them back), staying between none and all spent. Returns what is left. */
export function spendUse(e, n = 1) {
  e.used = Math.max(0, Math.min(usesMax(e), Math.floor(num(e.used)) + n));
  return usesLeft(e);
}

/** Moves the box at `from` to where the box at `to` is; the boxes between shift one place to make room. In place; returns the list. */
export function moveEntry(list, from, to) {
  if (from === to || !(from >= 0 && from < list.length) || !(to >= 0 && to < list.length)) return list;
  list.splice(to, 0, list.splice(from, 1)[0]);
  return list;
}

/** A page's name as shown on its pill; unnamed pages are numbered. */
export const pageName = (p, i) => String(p?.name || '').trim() || `Page ${i + 1}`;

/** Makes a loaded save's pages safe to draw: every page has its text and a list of entries, every entry its fields. In place. */
export function normalizePages(c) {
  c.customPages = (Array.isArray(c.customPages) ? c.customPages : []).filter(isObj);
  for (const p of c.customPages) {
    p.name = String(p.name ?? ''); p.text = String(p.text ?? '');
    p.entries = (Array.isArray(p.entries) ? p.entries : []).filter(isObj).map(e => ({ ...blankEntry(e.kind), ...e, kind: kindOf(e).key }));
    p.stats = (Array.isArray(p.stats) ? p.stats : []).filter(isObj).map(x => ({ ...blankStat(), ...x }));
  }
  return c.customPages;
}

/** A night's rest gives every counted ability its uses back and fills the attributes marked for it. Returns how many of them changed. */
export function restCustomPages(c) {
  let n = 0;
  for (const p of c.customPages || []) {
    for (const e of p.entries || []) if (e.rest !== false && num(e.used)) { e.used = 0; n++; }
    for (const x of p.stats || []) if (x.rest && hasMax(x) && num(x.cur) !== num(x.max)) { x.cur = num(x.max); n++; }
  }
  return n;
}

// ---- attributes ----

/** An attribute has a maximum when its box is filled in. */
export const hasMax = x => x?.max !== '' && x?.max != null && !Number.isNaN(parseFloat(x.max));

/** Adds `n` to an attribute's number (negative takes away). One with a maximum stays between 0 and it; one without is free. Returns the new number. */
export function stepStat(x, n) {
  const v = num(x.cur) + n;
  x.cur = hasMax(x) ? Math.max(0, Math.min(num(x.max), v)) : v;
  return x.cur;
}

// ---- roll formulas ----

const key = s => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
const ABILS = ['str', 'dex', 'con', 'int', 'wis', 'cha'];

/** The sheet numbers a formula may name besides the ability modifiers and the skills (shown in the Roll box's help). */
export const SHEET_VAR_NAMES = ['level', 'bab', 'fort', 'ref', 'will', 'ac', 'touch', 'flat', 'init', 'cmb', 'cmd', 'hp', 'speed'];

/**
 * The names a roll formula may use, each a whole number, read from compute()'s result `d` (nothing is worked out here):
 * the ability modifiers (str...cha) and scores ("str score"), level, bab, the saves, AC (ac, touch, flat), init, cmb, cmd, hp (the
 * maximum), speed, and every skill by its name ("stealth", "knowledge (arcana)"). Then every page's attributes by name (and "name|max");
 * an attribute named like a sheet number wins.
 */
export function rollVars(c, d = {}) {
  const v = {}, int = n => Math.trunc(num(n));
  for (const [k, s] of Object.entries(d.skills || {})) v[key(k)] = int(s?.total);
  for (const a of ABILS) { v[a] = int(d.abilities?.[a]?.mod); v[a + ' score'] = int(d.abilities?.[a]?.score); }
  Object.assign(v, {
    level: int(d.level), bab: int(d.bab), fort: int(d.saves?.fort?.total), ref: int(d.saves?.ref?.total), will: int(d.saves?.will?.total),
    ac: int(d.ac?.total), touch: int(d.ac?.touch), flat: int(d.ac?.flat), init: int(d.init), cmb: int(d.cmb), cmd: int(d.cmd), hp: int(d.hp?.max), speed: int(d.speed),
  });
  for (const p of c?.customPages || []) for (const x of p.stats || []) {
    const k = key(x.name);
    if (!k) continue;
    v[k] = int(x.cur);
    if (hasMax(x)) v[k + '|max'] = int(x.max);
  }
  return v;
}

const FUNCS = { floor: Math.floor, ceil: Math.ceil, round: Math.round, abs: Math.abs, min: Math.min, max: Math.max };

/** Plain arithmetic: numbers, + - * /, brackets and floor, ceil, round, abs, min, max. Returns the number, or throws on anything else. */
export function arithmetic(text) {
  const toks = String(text).match(/\d+\.?\d*|[a-z]+|[-+*/(),]|\S/g) || [];
  let i = 0;
  const bad = () => { throw new Error('Use dice, numbers, + − × ÷ and brackets, like 1d20+5 or 2d6+@{level}/2'); };
  const sum = () => { let a = prod(); while (toks[i] === '+' || toks[i] === '-') a = toks[i++] === '+' ? a + prod() : a - prod(); return a; };
  const prod = () => { let a = unary(); while (toks[i] === '*' || toks[i] === '/') a = toks[i++] === '*' ? a * unary() : a / unary(); return a; };
  const unary = () => (toks[i] === '-' ? (i++, -unary()) : toks[i] === '+' ? (i++, unary()) : atom());
  const atom = () => {
    const t = toks[i++];
    if (t === undefined) bad();
    if (/^\d/.test(t)) return parseFloat(t);
    if (t === '(') { const a = sum(); if (toks[i++] !== ')') bad(); return a; }
    if (FUNCS[t] && toks[i] === '(') {
      i++;
      const args = [sum()];
      while (toks[i] === ',') { i++; args.push(sum()); }
      if (toks[i++] !== ')') bad();
      return FUNCS[t](...args);
    }
    return bad();
  };
  const out = sum();
  if (i < toks.length || !Number.isFinite(out)) bad();
  return out;
}

/** "1d20+(3+1)*2-d4" cut at the + and − outside brackets: [{neg, body}]. */
function topTerms(s) {
  const terms = [];
  let depth = 0, start = 0, neg = false;
  const push = end => { if (end > start) terms.push({ neg, body: s.slice(start, end) }); };
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if ((ch === '+' || ch === '-') && depth === 0 && (i === start ? true : !'*/,('.includes(s[i - 1]))) {
      if (i === start) { if (ch === '-') neg = !neg; start = i + 1; continue; } // a sign in front of the term: "--2", "+-2"
      push(i);
      neg = ch === '-'; start = i + 1;
    }
  }
  push(s.length);
  return terms;
}

/** True for "(...)" or "floor(...)" as a whole: the first bracket closes at the very end. */
function oneGroup(s) {
  const open = s.indexOf('(');
  if (open < 0 || !s.endsWith(')') || (open > 0 && !FUNCS[s.slice(0, open)])) return false;
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    if (s[i] === '(') depth++;
    else if (s[i] === ')' && --depth === 0) return i === s.length - 1;
  }
  return false;
}

/**
 * An entry's `roll` text as the rolls it offers: [{label, expr}] with `expr` ready for the dice roller ("1d20+7"), or
 * [{label, error}] when a formula cannot be rolled (an unknown @{name}, or something that is not dice and arithmetic).
 * The dice stay dice (their number may be worked out: "(@{level}/2)d6"); everything else is added up into one number, each
 * term rounded down first, as fractions are in Pathfinder ("@{level}/2" at 5th level is 2).
 */
export function parseRolls(text, vars = {}) {
  return String(text ?? '').split(/[;\n]/).map(s => s.trim()).filter(Boolean).map(part => {
    const m = part.match(/^([^:{}]*):(.*)$/);
    const label = m ? m[1].trim() : '';
    const missing = [];
    const s = (m ? m[2] : part).replace(/@\{([^}]*)\}/g, (_, n) => {
      const k = key(n).replace(/\s*\|\s*/, '|');
      if (!(k in vars)) { missing.push(n.trim()); return '0'; }
      return `(${vars[k]})`; // in brackets, so a negative number stays one number
    }).toLowerCase().replace(/\s+/g, '').replace(/×/g, '*').replace(/÷/g, '/');
    if (missing.length) return { label, error: `No attribute called ${missing.map(n => `“${n}”`).join(', ')}` };
    if (!s) return { label, error: 'Nothing to roll' };
    try {
      const dice = [];
      let flat = 0;
      for (const t of topTerms(s)) {
        const die = t.body.match(/^(.*)d(\d+)$/);
        if (die) {
          if (!/^\d*$/.test(die[1]) && !oneGroup(die[1])) throw new Error('Dice cannot be multiplied or divided. For the number of dice use brackets: (@{level}/2)d6');
          const n = die[1] === '' ? 1 : Math.trunc(arithmetic(die[1]));
          if (n) dice.push(`${(n < 0) !== t.neg ? '-' : dice.length ? '+' : ''}${Math.abs(n)}d${die[2]}`);
        } else flat += (t.neg ? -1 : 1) * Math.trunc(arithmetic(t.body));
      }
      const expr = dice.join('') + (flat || !dice.length ? (flat < 0 ? '-' : '+') + Math.abs(flat) : '');
      parseDice(expr); // the roller's own limits (how many dice, how many sides)
      return { label, expr };
    } catch (e) { return { label, error: e.message }; }
  });
}
