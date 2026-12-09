// Spells only one god's worshipers, or one race or culture, may learn ("warpriest 1 (Abadar)" on Archives of Nethys). The compendium
// gives such a spell `restricted: {kind: 'god' | 'race', name, text}` (tools/build_data.py, spell_restriction); a spell in a spellbook
// keeps a copy. Pure: whether a character qualifies, and the badge that says so. Hard to miss on purpose: a pick that breaks the rule
// is red, one the app cannot check (a culture, a blank deity) is amber.

const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const key = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

/** 'yes' (the character qualifies), 'no' (it does not) or 'unknown' (blank deity, or a culture the sheet does not record). */
export function restrictionFit(r, c) {
  if (!r) return 'yes';
  if (r.kind === 'god') {
    const deity = String(c?.deity || '').toLowerCase();
    if (!deity.trim()) return 'unknown';
    return new RegExp(`(^|[^a-z])${r.name.toLowerCase().replace(/[^a-z0-9 ]/g, '.')}($|[^a-z])`).test(deity) ? 'yes' : 'no';
  }
  const race = c?.race === 'Custom' ? c?.customRace?.name : c?.race;
  if (key(race) === key(r.name)) return 'yes';
  return RACE_NAMES.has(key(r.name)) ? 'no' : 'unknown';
}

// Restrictions that name a race the sheet records (the rest are cultures such as Taldan or Ulfen, which it does not).
const RACE_NAMES = new Set(['catfolk', 'drow', 'dwarf', 'gathlain', 'ghoran', 'goblin', 'grippli', 'halforc', 'halfling', 'kobold', 'nagaji',
  'tengu', 'tiefling', 'vineleshy']);

const WHO = r => (r.kind === 'god' ? `worshipers of ${r.name}` : `${r.name} characters`);

/** What the badge's hover text says for this character. */
export function restrictionNote(r, c) {
  const fit = restrictionFit(r, c);
  if (fit === 'yes') return `Only ${WHO(r)} can learn this spell. You qualify.`;
  if (fit === 'no') return `Only ${WHO(r)} can learn this spell. ${r.kind === 'god' ? `Your deity is ${c?.deity}.` : 'Your race is different.'}`;
  return `Only ${WHO(r)} can learn this spell. ${r.kind === 'god' ? 'Set your deity on the Character tab to check.' : 'Check that your character is one.'}`;
}

/** A badge for a spell's row or chip: '' when the spell has no restriction. `long` spells out who may learn it. */
export function restrictionBadge(r, c, { long = false } = {}) {
  if (!r) return '';
  const fit = restrictionFit(r, c);
  const label = fit === 'yes' ? `✓ ${r.name}` : long ? `⚠ Only ${WHO(r)}` : `⚠ ${r.name} only`;
  return `<span class="restrict-badge fit-${fit}" title="${esc(restrictionNote(r, c))}">${esc(label)}</span>`;
}

const BANNER = /<p class="spell-restricted">[\s\S]*?<\/p>/;

/** The warning on top of a spell's description, for this character: red when it cannot learn the spell, amber when the sheet
 * cannot tell, green when it qualifies. Without a character (or a restriction) the compendium's own banner is left as it is. */
export function restrictionBanner(html, r, c) {
  html = String(html ?? '');
  if (!r || !c || !BANNER.test(html)) return html;
  const fit = restrictionFit(r, c);
  const who = `Only ${WHO(r)} can learn it, even from a class list it is on.`;
  const body = fit === 'no' ? `<b>⚠ You can’t learn this spell.</b> ${esc(who)} ${esc(r.kind === 'god' ? `Your deity is ${c.deity}.` : 'Your race is different.')}`
    : fit === 'yes' ? `<b>✓ Restricted spell.</b> ${esc(who)} You qualify.`
    : `<b>⚠ Restricted spell.</b> ${esc(who)} ${esc(r.kind === 'god' ? 'Set your deity on the Character tab to check.' : 'Check that your character is one.')}`;
  return html.replace(BANNER, () => `<p class="spell-restricted fit-${fit}">${body}</p>`);
}
