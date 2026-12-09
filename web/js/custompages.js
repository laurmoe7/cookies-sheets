// The player's own pages (the sheet's Custom tab), for a campaign's house rules and homebrew: mythic powers, sanity, boons, hero points.
// Pure, no DOM; the tab is views/custompages.js. Saved in `c.customPages`:
//   [{name, text, entries: [{name, tag, notes, perDay, used}]}]
// `text` is the page's free notes. An entry is one ability, boon or rule; `tag` is a short label of the player's own ("Mythic", "Swift
// action"), `perDay` its uses a day ('' or 0 = not counted) and `used` how many are spent since the last rest.

const num = v => parseFloat(v) || 0;
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);

export const blankPage = (name = '') => ({ name, text: '', entries: [] });
export const blankEntry = () => ({ name: '', tag: '', notes: '', perDay: '', used: 0 });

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
  }
  return c.customPages;
}

/** A night's rest gives every counted ability its uses back. Returns how many abilities had some spent. */
export function restCustomPages(c) {
  let n = 0;
  for (const p of c.customPages || []) for (const e of p.entries || []) if (num(e.used)) { e.used = 0; n++; }
  return n;
}
