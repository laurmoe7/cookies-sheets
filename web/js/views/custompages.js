// The sheet's Custom tab: pages the player makes for a campaign's own rules (mythic powers, boons, sanity, hero points...).
// Each page is a pill; it holds attributes (named numbers, as on a Roll20 sheet), boxes of several kinds (abilities, items, spells,
// feats, notes: KINDS in ../custompages.js says which fields each shows) and a box of free notes. A roll button is a data-roll-dice button, so roller.js opens the usual roll window.
// The save shape and the uses arithmetic are in ../custompages.js.
import { state, changed } from '../app.js';
import { esc, $, confirmBox, toast } from '../ui.js';
import { KINDS, kindOf, itemsWeight, blankPage, blankEntry, blankStat, usesMax, usesLeft, spendUse, pageName, hasMax, stepStat, rollVars, parseRolls } from '../custompages.js';

const PIPS_UP_TO = 10; // more uses than this show as a number instead of dots

function usesHtml(e, path) {
  const max = usesMax(e), left = usesLeft(e), word = kindOf(e).counted, rest = e.rest !== false;
  const shown = !max ? '' : max <= PIPS_UP_TO
    ? `<span class="pips" title="${left} of ${max} left">${Array.from({ length: max }, (_, k) => `<i class="pip ${k < left ? '' : 'used'}"></i>`).join('')}</span>`
    : `<b title="Left">${left} / ${max}</b>`;
  return `<div class="row cp-uses">
      <label class="small muted" title="How many ${word.toLowerCase()} it has. Leave it empty for something that is not counted.">${word}
        <input type="number" class="num w3" min="0" data-bind="${path}.perDay" data-type="num" data-rerender value="${esc(e.perDay ?? '')}" placeholder="–"></label>
      ${max ? `<label class="small muted cp-stat-rest" title="A rest gives them all back. Untick it for charges that are gone once spent."><input type="checkbox" data-bind="${path}.rest" ${rest ? 'checked' : ''}> a day</label>
        ${shown}<span class="grow"></span>
        <button class="btn small ghost" data-cp-back="${path}" ${left >= max ? 'disabled' : ''} title="Give one use back">＋</button>
        <button class="btn small ${left ? 'primary' : ''}" data-cp-use="${path}" ${left ? '' : 'disabled'} title="Spend one${rest ? '. A rest gives them all back.' : ''}">Use</button>` : ''}
    </div>`;
}

const ROLL_HELP = 'Dice to roll, like 1d20+5. Several go apart by “;” and may have a name: Attack: 1d20+@{str}; Damage: 2d6+3. '
  + '@{name} is the number of an attribute on any of your pages (@{name|max} its maximum); From the sheet: @{str} to @{cha} (ability modifiers; @{str score} for the score), @{level}, @{bab}, @{fort}, @{ref}, @{will}, @{ac}, @{touch}, @{flat}, @{init}, @{cmb}, @{cmd}, @{hp}, @{speed} and any skill by name, like @{stealth}. '
  + 'Sums work too: + − * / and brackets, floor(), ceil(), round(), min(), max(). Fractions round down: 2d6+@{level}/2, or (@{level}/2)d6 for the number of dice.';

/** The roll buttons under an entry's Roll box, or what is wrong with a formula. */
function rollsHtml(e, vars) {
  const rolls = parseRolls(e.roll, vars);
  if (!rolls.length) return '';
  const name = e.name || 'Ability';
  const what = r => (r.label && !name.toLowerCase().includes(r.label.toLowerCase()) ? `${name} ${r.label}` : name); // not "Mythic Surge Surge"
  return `<div class="row cp-rolls">${rolls.map(r => r.error
    ? `<span class="small bad" title="${esc(r.error)}">⚠ ${esc(r.label ? r.label + ': ' : '')}${esc(r.error)}</span>`
    : `<button class="nb" data-roll-dice="${esc(r.expr)}" data-roll-scope="custom" data-roll-label="${esc(what(r))}" data-tip="${esc(what(r) + '\nClick to roll ' + r.expr)}">🎲 ${esc(r.label || r.expr)}</button>`).join('')}</div>`;
}

/** One attribute: its name, its number with − and ＋, and a maximum if it has one. */
const statHtml = (x, path) => `<div class="cp-stat" title="In a roll: @{${esc(x.name || 'name')}}${hasMax(x) ? ` and @{${esc(x.name || 'name')}|max}` : ''}">
    <input type="text" class="cp-stat-name" data-bind="${path}.name" data-rerender value="${esc(x.name || '')}" placeholder="Name">
    <span class="stepper"><button data-cp-step="-1" data-cp-stat="${path}" aria-label="One less" title="One less">−</button><button data-cp-step="1" data-cp-stat="${path}" aria-label="One more" title="One more">＋</button></span>
    <input type="number" class="num w3" data-bind="${path}.cur" data-type="num" data-rerender value="${esc(x.cur ?? 0)}" title="Its number now">
    <span class="muted">/</span>
    <input type="number" class="num w3" data-bind="${path}.max" data-type="num" data-rerender value="${esc(x.max ?? '')}" placeholder="max" title="Its maximum. Leave it empty for a plain number (a tier, a bonus).">
    ${hasMax(x) ? `<label class="small muted cp-stat-rest" title="A rest fills it back up to its maximum"><input type="checkbox" data-bind="${path}.rest" ${x.rest ? 'checked' : ''}> rest refills</label>` : '<span></span>'}
    <button class="icon-btn" data-cp-del="${path}" title="Remove">✕</button></div>`;

/** An item's own line: how many, what each weighs and what it is worth. */
const itemHtml = (e, path) => `<div class="row cp-item">
    <label class="small muted">Qty <input type="number" class="num w3" min="0" data-bind="${path}.qty" data-type="num" data-rerender value="${esc(e.qty ?? 1)}"></label>
    <label class="small muted" title="What one of them weighs, in pounds">Weight <input type="number" class="num w3" min="0" step="any" data-bind="${path}.weight" data-type="num" data-rerender value="${esc(e.weight ?? '')}" placeholder="lb"></label>
    <label class="small muted">Value <input type="text" class="cp-value" data-bind="${path}.value" value="${esc(e.value || '')}" placeholder="250 gp"></label></div>`;

const kindSelect = (e, path) => `<select class="cp-kind" data-bind="${path}.kind" data-rerender title="What kind of box this is. Changing it keeps what you typed.">${KINDS.map(k => `<option value="${k.key}" ${k === kindOf(e) ? 'selected' : ''}>${esc(k.name)}</option>`).join('')}</select>`;

function entryHtml(e, path, vars) {
  const k = kindOf(e);
  return `<div class="note-card cp-entry cp-${k.key} ${!k.plain && usesMax(e) && !usesLeft(e) ? 'spent' : ''}">
    <div class="row"><input type="text" class="grow cp-name" data-bind="${path}.name" value="${esc(e.name || '')}" placeholder="Name">
      ${k.level ? `<input type="number" class="num w3" min="0" max="9" data-bind="${path}.level" data-type="num" value="${esc(e.level ?? '')}" placeholder="Lvl" title="Spell level">` : ''}
      ${k.plain ? '' : `<input type="text" class="cp-tag" data-bind="${path}.tag" value="${esc(e.tag || '')}" placeholder="${esc(k.tag)}" title="A short label of your own">`}
      ${kindSelect(e, path)}
      <button class="icon-btn" data-cp-del="${path}" title="Remove">✕</button></div>
    ${k.item ? itemHtml(e, path) : ''}
    ${k.plain ? '' : `${usesHtml(e, path)}
    <input type="text" class="full cp-roll" data-bind="${path}.roll" data-rerender value="${esc(e.roll || '')}" placeholder="Roll: 1d20+@{str}; Damage: 2d6+3" title="${esc(ROLL_HELP)}">
    ${rollsHtml(e, vars)}`}
    <textarea class="full" rows="5" data-bind="${path}.notes" placeholder="${esc(k.hint)}">${esc(e.notes || '')}</textarea></div>`;
}

/** The page's boxes, one section per kind that has any, in KINDS order. */
function sectionsHtml(p, at, vars) {
  return KINDS.map(k => {
    const mine = p.entries.map((e, i) => ({ e, i })).filter(x => kindOf(x.e) === k);
    if (!mine.length) return '';
    const lb = k.item ? itemsWeight(p) : 0;
    return `<h3>${esc(k.plural)}${lb ? ` <span class="small muted cp-weight">${lb} lb</span>` : ''}</h3>
      <div class="note-grid">${mine.map(x => entryHtml(x.e, `customPages.${at}.entries.${x.i}`, vars)).join('')}</div>`;
  }).join('');
}

export function renderCustomPages(body, c) {
  const pages = (c.customPages ||= []);
  if (!(state.customPage >= 0 && state.customPage < pages.length)) state.customPage = Math.max(0, pages.length - 1);
  const at = state.customPage, p = pages[at];
  const vars = rollVars(c, state.derived || {});
  const pills = pages.map((x, i) => `<button class="subtab ${i === at ? 'active' : ''}" role="tab" data-cp-page="${i}">${esc(pageName(x, i))}${x.entries?.length ? ` <span class="count">${x.entries.length}</span>` : ''}</button>`).join('');
  body.innerHTML = !p ? `<section class="card cp-empty">
      <h3>Your own pages</h3>
      <p class="muted">For anything your campaign adds to the rules: mythic powers, boons from the GM, a sanity or corruption track, house rules, homebrew abilities.
        Make a page, name it, and add its attributes (numbers you track, like a mythic tier or sanity) and its abilities, items, spells, feats and notes.
        They can have dice to roll, and uses or charges that a rest refills.</p>
      <button class="btn primary" data-cp-new>＋ Add a page</button></section>`
    : `<div class="notes-tab custom-tab">
      <div class="row subtab-bar"><div class="subtabs" role="tablist">${pills}</div><button class="btn small ghost" data-cp-new title="Another page of your own">＋ New page</button></div>
      <section class="card">
        <div class="row cp-head"><input type="text" class="grow cp-title" data-bind="customPages.${at}.name" data-rerender value="${esc(p.name || '')}" placeholder="Name this page (Mythic, Boons, House rules…)">
          ${at > 0 ? '<button class="icon-btn" data-cp-move="-1" title="Move this page left">◀</button>' : ''}${at < pages.length - 1 ? '<button class="icon-btn" data-cp-move="1" title="Move this page right">▶</button>' : ''}
          <button class="btn small ghost" data-cp-drop title="Delete this page and everything on it">Delete page</button></div>
        <h3>Attributes <button class="btn small ghost" data-cp-stat-add>＋ Add</button></h3>
        ${(p.stats ||= []).length ? `<div class="cp-stats">${p.stats.map((x, i) => statHtml(x, `customPages.${at}.stats.${i}`)).join('')}</div>`
          : '<p class="muted small">Numbers of your own to track or to use in rolls: a mythic tier, sanity 40 / 60, hero points. An ability’s roll can use one as @{its name}.</p>'}
        <div class="row cp-add"><span class="small muted">Add</span>${KINDS.map(k => `<button class="btn small ghost" data-cp-add="${k.key}">＋ ${esc(k.name)}</button>`).join('')}</div>
        ${p.entries.length ? sectionsHtml(p, at, vars) : '<p class="muted small">Nothing here yet. Add an ability, an item, a spell, a feat or a note; give it dice to roll, or uses and charges, if it has them.</p>'}
        <h3>Page notes</h3>
        <textarea class="full cp-text" rows="8" data-bind="customPages.${at}.text" placeholder="The rules of this page, how you earn or spend things, anything to remember…">${esc(p.text || '')}</textarea>
      </section></div>`;

  const entryAt = path => { const parts = path.split('.'), i = +parts.pop(), list = p[parts.pop()]; return { list, i, e: list[i] }; }; // an entry or a stat of this page
  body.addEventListener('click', async ev => {
    const t = ev.target.closest('[data-cp-page],[data-cp-new],[data-cp-add],[data-cp-del],[data-cp-drop],[data-cp-move],[data-cp-use],[data-cp-back],[data-cp-stat-add],[data-cp-step]');
    if (!t) return;
    const ds = t.dataset;
    if (ds.cpPage !== undefined) { state.customPage = +ds.cpPage; return changed({ rerender: true }); }
    if (ds.cpNew !== undefined) {
      pages.push(blankPage());
      state.customPage = pages.length - 1;
      changed({ rerender: true });
      return $('.cp-title', document)?.focus();
    }
    if (ds.cpAdd !== undefined) {
      p.entries.push(blankEntry(ds.cpAdd));
      changed({ rerender: true });
      const names = document.querySelectorAll(`#tab-body .cp-${kindOf({ kind: ds.cpAdd }).key} .cp-name`); // the new one is the last of its kind
      return names[names.length - 1]?.focus();
    }
    if (ds.cpStatAdd !== undefined) {
      p.stats.push(blankStat());
      changed({ rerender: true });
      const names = document.querySelectorAll('#tab-body .cp-stat-name');
      return names[names.length - 1]?.focus();
    }
    if (ds.cpStep) { stepStat(entryAt(ds.cpStat).e, +ds.cpStep); return changed({ rerender: true }); }
    if (ds.cpDel) {
      const { list, i, e } = entryAt(ds.cpDel);
      // An entry you just added and never filled in goes without asking.
      if ((e.name || e.notes || e.tag || e.roll) && !await confirmBox(`Remove ${e.name ? `“${e.name}”` : 'this entry'}?`, 'Remove')) return;
      list.splice(i, 1);
      return changed({ rerender: true });
    }
    if (ds.cpDrop !== undefined) {
      const full = p.entries.length || p.stats.length || p.text || p.name;
      if (full && !await confirmBox(`Delete the page “${pageName(p, at)}”${p.entries.length ? ` and its ${p.entries.length} entr${p.entries.length === 1 ? 'y' : 'ies'}` : ''}?`, 'Delete page')) return;
      pages.splice(at, 1);
      state.customPage = Math.max(0, at - 1);
      return changed({ rerender: true });
    }
    if (ds.cpMove) {
      const to = at + +ds.cpMove;
      if (to < 0 || to >= pages.length) return;
      pages.splice(to, 0, pages.splice(at, 1)[0]);
      state.customPage = to;
      return changed({ rerender: true });
    }
    const path = ds.cpUse || ds.cpBack;
    if (path) {
      const { e } = entryAt(path);
      const left = spendUse(e, ds.cpUse ? 1 : -1);
      changed({ rerender: true });
      if (ds.cpUse) toast(`${e.name || 'Ability'}: ${left} left today`);
    }
  });
}
