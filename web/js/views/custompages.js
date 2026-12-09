// The sheet's Custom tab: pages the player makes for a campaign's own rules (mythic powers, boons, sanity, hero points...).
// Each page is a pill; it holds attributes (named numbers, as on a Roll20 sheet), abilities (name, a short label, dice to roll,
// uses a day, description) and a box of free notes. A roll button is a data-roll-dice button, so roller.js opens the usual roll window.
// The save shape and the uses arithmetic are in ../custompages.js.
import { state, changed } from '../app.js';
import { esc, $, confirmBox, toast } from '../ui.js';
import { blankPage, blankEntry, blankStat, usesMax, usesLeft, spendUse, pageName, hasMax, stepStat, rollVars, parseRolls } from '../custompages.js';

const PIPS_UP_TO = 10; // more uses than this show as a number instead of dots

function usesHtml(e, path) {
  const max = usesMax(e), left = usesLeft(e);
  const shown = !max ? '' : max <= PIPS_UP_TO
    ? `<span class="pips" title="${left} of ${max} left today">${Array.from({ length: max }, (_, k) => `<i class="pip ${k < left ? '' : 'used'}"></i>`).join('')}</span>`
    : `<b title="Left today">${left} / ${max}</b>`;
  return `<div class="row cp-uses">
      <label class="small muted" title="How many times a day it can be used. Leave it empty for something that is not counted.">Uses a day
        <input type="number" class="num w3" min="0" data-bind="${path}.perDay" data-type="num" data-rerender value="${esc(e.perDay ?? '')}" placeholder="–"></label>
      ${max ? `${shown}<span class="grow"></span>
        <button class="btn small ghost" data-cp-back="${path}" ${left >= max ? 'disabled' : ''} title="Give one use back">＋</button>
        <button class="btn small ${left ? 'primary' : ''}" data-cp-use="${path}" ${left ? '' : 'disabled'} title="Spend one use. A rest gives them all back.">Use</button>` : ''}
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

const entryHtml = (e, path, vars) => `<div class="note-card cp-entry ${usesMax(e) && !usesLeft(e) ? 'spent' : ''}">
    <div class="row"><input type="text" class="grow cp-name" data-bind="${path}.name" value="${esc(e.name || '')}" placeholder="Name">
      <input type="text" class="cp-tag" data-bind="${path}.tag" value="${esc(e.tag || '')}" placeholder="Label" title="A short label of your own: Mythic, Boon, Swift action, Passive…">
      <button class="icon-btn" data-cp-del="${path}" title="Remove">✕</button></div>
    ${usesHtml(e, path)}
    <input type="text" class="full cp-roll" data-bind="${path}.roll" data-rerender value="${esc(e.roll || '')}" placeholder="Roll: 1d20+@{str}; Damage: 2d6+3" title="${esc(ROLL_HELP)}">
    ${rollsHtml(e, vars)}
    <textarea class="full" rows="5" data-bind="${path}.notes" placeholder="What it does">${esc(e.notes || '')}</textarea></div>`;

export function renderCustomPages(body, c) {
  const pages = (c.customPages ||= []);
  if (!(state.customPage >= 0 && state.customPage < pages.length)) state.customPage = Math.max(0, pages.length - 1);
  const at = state.customPage, p = pages[at];
  const vars = rollVars(c, state.derived || {});
  const pills = pages.map((x, i) => `<button class="subtab ${i === at ? 'active' : ''}" role="tab" data-cp-page="${i}">${esc(pageName(x, i))}${x.entries?.length ? ` <span class="count">${x.entries.length}</span>` : ''}</button>`).join('');
  body.innerHTML = !p ? `<section class="card cp-empty">
      <h3>Your own pages</h3>
      <p class="muted">For anything your campaign adds to the rules: mythic powers, boons from the GM, a sanity or corruption track, house rules, homebrew abilities.
        Make a page, name it, and add its attributes (numbers you track, like a mythic tier or sanity) and abilities.
        Abilities can have dice to roll and uses a day that a rest refills.</p>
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
        <h3>Abilities <button class="btn small ghost" data-cp-add>＋ Add</button></h3>
        <div class="note-grid">${p.entries.length ? p.entries.map((e, i) => entryHtml(e, `customPages.${at}.entries.${i}`, vars)).join('')
          : '<p class="muted small">Nothing here yet. Add an ability, boon or rule, and give it dice to roll or uses a day if it has them.</p>'}</div>
        <h3>Notes</h3>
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
      p.entries.push(blankEntry());
      changed({ rerender: true });
      const names = document.querySelectorAll('#tab-body .cp-name');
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
