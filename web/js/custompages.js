// The player's own pages (the sheet's Custom tab), for a campaign's house rules and homebrew: mythic powers, sanity, boons, hero points.
// Pure, no DOM; the tab is views/custompages.js. Saved in `c.customPages`:
//   [{name, text, stats: [{name, cur, max, rest}], entries: [{name, tag, notes, roll, perDay, used}]}]
// `text` is the page's free notes. A stat is an attribute as on a Roll20 sheet: a named number, with a maximum when `max` is not ''
// (`rest`: a night's rest fills it back up). An entry is one ability, boon or rule; `tag` is a short label of the player's own ("Mythic",
// "Swift action"), `perDay` its uses a day ('' or 0 = not counted) and `used` how many are spent since the last rest.
// `roll` is its dice, one or more formulas apart by ';': "Attack: 1d20+@{str}+@{Tier}; Damage: 2d6+3". @{name} is an attribute of any
// page (@{name|max} its maximum) or a number of the sheet (rollVars), as in a Roll20 macro.

import { parseDice } from './dice.js';

const num = v => parseFloat(v) || 0;
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);

export const blankPage = (name = '') => ({ name, text: '', stats: [], entries: [] });
export const blankEntry = () => ({ name: '', tag: '', notes: '', roll: '', perDay: '', used: 0 });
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

/** A page's name as shown on its pill; unnamed pages are numbered. */
export const pageName = (p, i) => String(p?.name || '').trim() || `Page ${i + 1}`;

/** Makes a loaded save's pages safe to draw: every page has its text and a list of entries, every entry its fields. In place. */
export function normalizePages(c) {
  c.customPages = (Array.isArray(c.customPages) ? c.customPages : []).filter(isObj);
  for (const p of c.customPages) {
    p.name = String(p.name ?? ''); p.text = String(p.text ?? '');
    p.entries = (Array.isArray(p.entries) ? p.entries : []).filter(isObj).map(e => ({ ...blankEntry(), ...e }));
    p.stats = (Array.isArray(p.stats) ? p.stats : []).filter(isObj).map(x => ({ ...blankStat(), ...x }));
  }
  return c.customPages;
}

/** A night's rest gives every counted ability its uses back and fills the attributes marked for it. Returns how many of them changed. */
export function restCustomPages(c) {
  let n = 0;
  for (const p of c.customPages || []) {
    for (const e of p.entries || []) if (num(e.used)) { e.used = 0; n++; }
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
const SHEET_VARS = ['str', 'dex', 'con', 'int', 'wis', 'cha', 'level', 'bab'];

/** The names a roll formula may use, each a whole number: the sheet's ability modifiers (str...cha), level and bab from compute()'s
 *  result `d`, then every page's attributes by name (and "name|max"). An attribute named like a sheet number wins. */
export function rollVars(c, d = {}) {
  const v = {};
  for (const a of SHEET_VARS.slice(0, 6)) v[a] = Math.trunc(num(d.abilities?.[a]?.mod));
  v.level = Math.trunc(num(d.level)); v.bab = Math.trunc(num(d.bab));
  for (const p of c?.customPages || []) for (const x of p.stats || []) {
    const k = key(x.name);
    if (!k) continue;
    v[k] = Math.trunc(num(x.cur));
    if (hasMax(x)) v[k + '|max'] = Math.trunc(num(x.max));
  }
  return v;
}
export const SHEET_VAR_NAMES = SHEET_VARS;

const DICE = /^([+-]?(\d*d\d+|\d+))+$/;

/**
 * An entry's `roll` text as the rolls it offers: [{label, expr}] with `expr` ready for the dice roller ("1d20+7"), or
 * [{label, error}] when a formula cannot be rolled (an unknown @{name}, or something that is not dice and numbers).
 */
export function parseRolls(text, vars = {}) {
  return String(text ?? '').split(/[;\n]/).map(s => s.trim()).filter(Boolean).map(part => {
    const m = part.match(/^([^:{}]*):(.*)$/);
    const label = m ? m[1].trim() : '';
    const missing = [];
    let expr = (m ? m[2] : part).replace(/@\{([^}]*)\}/g, (_, n) => {
      const k = key(n).replace(/\s*\|\s*/, '|');
      if (!(k in vars)) { missing.push(n.trim()); return '0'; }
      return String(vars[k]);
    }).toLowerCase().replace(/\s+/g, '');
    if (missing.length) return { label, error: `No attribute called ${missing.map(n => `“${n}”`).join(', ')}` };
    // an attribute may be negative: 1d20+-2 is 1d20-2
    for (let was = ''; was !== expr;) { was = expr; expr = expr.replace(/\+-|-\+/g, '-').replace(/--/g, '+').replace(/\+\+/g, '+'); }
    if (!expr) return { label, error: 'Nothing to roll' };
    if (!DICE.test(expr)) return { label, error: 'Use dice and numbers, like 1d20+5 or 2d6+@{name}' };
    if (/^\d+(?![\dd])/.test(expr)) expr = '+' + expr; // "5+1d6": the roller reads a leading number only with its sign
    try { parseDice(expr); } catch (e) { return { label, error: e.message }; }
    return { label, expr };
  });
}
