// A god's or race's own spell: who qualifies, and the badge that says so.
import test from 'node:test';
import assert from 'node:assert/strict';
import { restrictionFit, restrictionBadge, restrictionNote } from '../web/js/spellrestrict.js';

const god = { kind: 'god', name: 'Abadar', text: 'Only worshipers of Abadar can learn this spell' };
const kuthon = { kind: 'god', name: 'Zon-Kuthon', text: '' };
const catfolk = { kind: 'race', name: 'Catfolk', text: '' };
const taldan = { kind: 'race', name: 'Taldan', text: '' };

test('a god spell fits only a worshiper of that god', () => {
  assert.equal(restrictionFit(god, { deity: 'Abadar' }), 'yes');
  assert.equal(restrictionFit(god, { deity: 'Abadar, Master of the First Vault' }), 'yes', 'a title after the name still counts');
  assert.equal(restrictionFit(god, { deity: 'Iomedae' }), 'no');
  assert.equal(restrictionFit(god, { deity: '' }), 'unknown', 'a blank deity cannot be checked');
  assert.equal(restrictionFit(kuthon, { deity: 'zon-kuthon' }), 'yes', 'case and punctuation do not matter');
  assert.equal(restrictionFit({ ...god, name: 'Kols' }, { deity: 'Nikolsa' }), 'no', 'a name inside another word is not a match');
});

test('a race spell fits that race; a culture cannot be checked', () => {
  assert.equal(restrictionFit(catfolk, { race: 'Catfolk' }), 'yes');
  assert.equal(restrictionFit(catfolk, { race: 'Human' }), 'no');
  assert.equal(restrictionFit(catfolk, { race: 'Custom', customRace: { name: 'catfolk' } }), 'yes', 'a custom race by its name');
  assert.equal(restrictionFit(taldan, { race: 'Human' }), 'unknown', 'the sheet does not record a culture');
  assert.equal(restrictionFit({ kind: 'race', name: 'Half-Orc' }, { race: 'Half-Orc' }), 'yes');
});

test('the badge is red when you do not qualify, amber when unknown, and absent on an open spell', () => {
  assert.equal(restrictionBadge(null, {}), '');
  assert.match(restrictionBadge(god, { deity: 'Iomedae' }), /fit-no.*⚠ Abadar only/);
  assert.match(restrictionBadge(god, { deity: 'Iomedae' }, { long: true }), /⚠ Only worshipers of Abadar/);
  assert.match(restrictionBadge(god, {}), /fit-unknown/);
  assert.match(restrictionBadge(god, { deity: 'Abadar' }), /fit-yes.*✓ Abadar/);
  assert.match(restrictionNote(god, { deity: 'Iomedae' }), /Your deity is Iomedae/);
  assert.match(restrictionBadge({ kind: 'god', name: '<x>' }, {}), /&lt;x&gt;/, 'escaped');
});

test('the description banner turns red, amber or green for the open character', async () => {
  const { restrictionBanner } = await import('../web/js/spellrestrict.js');
  const html = '<p class="spell-restricted"><b>⚠ Restricted spell.</b> generic</p><div>stat</div>';
  assert.match(restrictionBanner(html, god, { deity: 'Iomedae' }), /class="spell-restricted fit-no"><b>⚠ You can’t learn this spell\.<\/b>.*Your deity is Iomedae\./);
  assert.match(restrictionBanner(html, god, { deity: '' }), /fit-unknown.*Set your deity/);
  assert.match(restrictionBanner(html, god, { deity: 'Abadar' }), /fit-yes.*You qualify/);
  assert.equal(restrictionBanner(html, god, null), html, 'no character open: the compendium banner as it is');
  assert.equal(restrictionBanner('<div>x</div>', god, { deity: 'Iomedae' }), '<div>x</div>', 'no banner, nothing to change');
  assert.match(restrictionBanner(html, god, { deity: 'Iomedae' }), /<div>stat<\/div>$/, 'the rest is kept');
});
