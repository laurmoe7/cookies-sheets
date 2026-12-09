// The sheet's Custom tab: pages the player makes for a campaign's own rules (mythic powers, boons, sanity, hero points...).
// Each page is a pill; it holds attributes (named numbers, as on a Roll20 sheet), boxes of several kinds (abilities, items, spells,
// feats, notes: KINDS in ../custompages.js says which fields each shows) and a box of free notes.
// A box is read-first, like the rest of the sheet: it shows what you play from (name, uses, rolls, text); ✎ or a double-click opens its
// fields (`editing`, not saved), Done or Escape closes them. The ⠿ grip drags a box to another place among the boxes of its kind, or an
// attribute to another row. A roll button is a data-roll-dice button, so roller.js opens the usual roll window.
// A box's bonuses (`effects`, edited with the Buffs tab's editModifier) count on the sheet while its switch is on; compute() reads them.
// Several fields redraw the tab when they change (a formula's buttons, an item's weight); `carry` keeps the keyboard where it was going.
// The save shape and the uses arithmetic are in ../custompages.js.
import { state, changed } from '../app.js';
import { esc, $, confirmBox, toast, modal } from '../ui.js';
import { effectsText } from '../itemfx.js';
import { editModifier } from './sheet.js';
import { num } from '../calc.js';
import { KINDS, kindOf, itemsWeight, moveEntry, blankPage, blankEntry, blankStat, usesMax, usesLeft, spendUse, pageName, hasMax, stepStat, rollVars, parseRolls, copyEntry, exportPage, importPage, PAGE_TEMPLATES } from '../custompages.js';

const editing = new WeakSet(); // the boxes whose fields are open (a new box starts open)

let carry = null; // {bind, index, at, select}: the field Tab or a click was heading for when a change redrew the tab under it

const PIPS_UP_TO = 10, COUNT_FROM = 6; // dots up to 10 uses; the number beside them once the dots are too many to read at a glance // more uses than this show as a number instead of dots

function usesHtml(e, path, edit) {
  const max = usesMax(e), left = usesLeft(e), word = kindOf(e).counted, rest = e.rest !== false;
  if (!edit && !max) return '';
  const shown = !max ? '' : max <= PIPS_UP_TO
    ? `<span class="pips" title="${left} of ${max} left">${Array.from({ length: max }, (_, k) => `<i class="pip ${k < left ? '' : 'used'}"></i>`).join('')}</span>`
    : '';
  const count = max >= COUNT_FROM ? `<b class="cp-left" title="Left${rest ? ' today' : ''}">${left} / ${max}</b>` : '';
  const buttons = max ? `<span class="grow"></span>
        <button class="btn small ghost" data-cp-back="${path}" ${left >= max ? 'disabled' : ''} title="Give one back">＋</button>
        <button class="btn small ${left ? 'primary' : ''}" data-cp-use="${path}" ${left ? '' : 'disabled'} title="Spend one${rest ? '. A rest gives them all back.' : ''}">Use</button>` : '';
  if (!edit) return `<div class="row cp-uses"><span class="small muted">${word}${rest ? ' a day' : ''}</span>${shown}${count}${buttons}</div>`;
  return `<div class="row cp-uses">
      <label class="small muted" title="How many ${word.toLowerCase()} it has. Leave it empty for something that is not counted.">${word}
        <input type="number" class="num w3" min="0" data-bind="${path}.perDay" data-type="num" data-rerender value="${esc(e.perDay ?? '')}" placeholder="–"></label>
      ${max ? `<label class="small muted cp-stat-rest" title="A rest gives them all back. Untick it for charges that are gone once spent."><input type="checkbox" data-bind="${path}.rest" data-rerender ${rest ? 'checked' : ''}> a day</label>
        ${shown}${count}${buttons}` : ''}
    </div>`;
}

const ROLL_HELP = 'Dice to roll, like 1d20+5. Several go apart by “;” and may have a name: Attack: 1d20+@{str}; Damage: 2d6+3. '
  + '@{name} is the number of an attribute on any of your pages (@{name|max} its maximum). From the sheet: @{str} to @{cha} (ability modifiers; @{str score} for the score), @{level}, @{bab}, @{fort}, @{ref}, @{will}, @{ac}, @{touch}, @{flat}, @{init}, @{cmb}, @{cmd}, @{hp}, @{speed} and any skill by name, like @{stealth}. '
  + 'Sums work too: + − * / and brackets, floor(), ceil(), round(), min(), max(). Fractions round down: 2d6+@{level}/2, or (@{level}/2)d6 for the number of dice.';

/** The roll buttons under an entry's Roll box, or what is wrong with a formula. */
function rollsHtml(e, vars) {
  const rolls = parseRolls(e.roll, vars);
  if (!rolls.length) return '';
  const name = e.name || kindOf(e).name;
  const what = r => (r.label && !name.toLowerCase().includes(r.label.toLowerCase()) ? `${name} ${r.label}` : name); // not "Mythic Surge Surge"
  return `<div class="row cp-rolls">${rolls.map(r => r.error
    ? `<span class="small bad" title="${esc(r.error)}">⚠ ${esc(r.label ? r.label + ': ' : '')}${esc(r.error)}</span>`
    : `<button class="nb" data-roll-dice="${esc(r.expr)}" data-roll-scope="custom" data-roll-label="${esc(what(r))}" data-tip="${esc(what(r) + '\nClick to roll ' + r.expr)}">🎲 ${esc(r.label || r.expr)}</button>`).join('')}</div>`;
}

const grip = (list, i, title = 'Drag to move this box') => `<span class="cp-grip" draggable="true" data-cp-grip="${list}.${i}" title="${title}">⠿</span>`;

/** One attribute, laid out like a tracker on the Overview: its name, a bar when it has a maximum, − and ＋, and its number. */
function statHtml(x, path, i) {
  const max = hasMax(x) ? num(x.max) : 0, cur = num(x.cur);
  return `<div class="res-row cp-stat" data-cp-list="stats" data-cp-box="${i}" title="In a roll: @{${esc(x.name || 'name')}}${hasMax(x) ? ` and @{${esc(x.name || 'name')}|max}` : ''}">
    ${grip('stats', i, 'Drag to move this attribute')}
    <div class="res-name"><input type="text" class="cp-stat-name" data-bind="${path}.name" data-rerender value="${esc(x.name || '')}" placeholder="Name (e.g. Mythic tier, Sanity)"></div>
    ${max > 0 ? `<div class="res-bar"><div style="width:${Math.max(0, Math.min(100, cur / max * 100))}%"></div></div>` : '<div class="res-bar cp-hidden"></div>'}
    <span class="stepper"><button data-cp-step="-1" data-cp-stat="${path}" aria-label="One less" title="One less">−</button><button data-cp-step="1" data-cp-stat="${path}" aria-label="One more" title="One more">＋</button></span>
    <b class="res-val cp-stat-val"><input type="number" class="num w3" data-bind="${path}.cur" data-type="num" data-rerender value="${esc(x.cur ?? 0)}" title="Its number now"> /
      <input type="number" class="num w3" data-bind="${path}.max" data-type="num" data-rerender value="${esc(x.max ?? '')}" placeholder="max" title="Its maximum. Leave it empty for a plain number (a tier, a bonus)."></b>
    <label class="small muted cp-stat-rest ${hasMax(x) ? '' : 'cp-hidden'}" title="A rest fills it back up to its maximum"><input type="checkbox" data-bind="${path}.rest" ${x.rest ? 'checked' : ''} ${hasMax(x) ? '' : 'disabled'}> rest refills</label>
    <button class="icon-btn cp-pin ${x.pin ? 'on' : ''}" data-cp-pin="${path}" aria-pressed="${!!x.pin}" title="${x.pin ? 'Shown on the Overview, in Class resources & trackers. Click to take it off.' : 'Show it on the Overview too, in Class resources & trackers'}">📌</button>
    <button class="icon-btn" data-cp-del="${path}" title="Remove this attribute">✕</button></div>`;
}

/** An item's own line: how many, what each weighs and what it is worth. */
const itemHtml = (e, path) => `<div class="row cp-item">
    <label class="small muted">Qty <input type="number" class="num w3" min="0" data-bind="${path}.qty" data-type="num" data-rerender value="${esc(e.qty ?? 1)}"></label>
    <label class="small muted" title="What one of them weighs, in pounds">Weight <input type="number" class="num w3" min="0" step="any" data-bind="${path}.weight" data-type="num" data-rerender value="${esc(e.weight ?? '')}" placeholder="lb"></label>
    <label class="small muted">Value <input type="text" class="cp-value" data-bind="${path}.value" value="${esc(e.value || '')}" placeholder="250 gp"></label></div>`;

const kindSelect = (e, path) => `<select class="cp-kind" data-bind="${path}.kind" data-rerender title="What kind of box this is. Changing it keeps what you typed.">${KINDS.map(k => `<option value="${k.key}" ${k === kindOf(e) ? 'selected' : ''}>${esc(k.name)}</option>`).join('')}</select>`;

/** A box as you read it in play: its name, what kind of thing it is, its uses and rolls, and its text. */
function viewHtml(e, path, vars, k, i) {
  const facts = k.item ? [num(e.qty) !== 1 ? `×${num(e.qty)}` : '', num(e.weight) ? `${num(e.weight)} lb${num(e.qty) > 1 ? ' each' : ''}` : '', e.value].filter(Boolean) : [];
  const chips = [k.level && e.level !== '' && e.level != null ? `Level ${e.level}` : '', e.tag].filter(Boolean);
  return `<div class="note-card cp-entry cp-view cp-${k.key} ${usesMax(e) && !usesLeft(e) ? 'spent' : ''}" data-cp-list="entries" data-cp-box="${i}" data-cp-kind="${k.key}">
    <div class="row cp-top">${grip('entries', i)}<span class="grow cp-name">${e.name ? esc(e.name) : `<span class="muted">Unnamed ${esc(k.name.toLowerCase())}</span>`}</span>
      ${chips.map(t => `<span class="cp-chip">${esc(t)}</span>`).join('')}
      <button class="icon-btn" data-cp-edit="${path}" title="Edit (or double-click the box)">✎</button></div>
    ${facts.length ? `<div class="small muted cp-facts">${facts.map(esc).join(' · ')}</div>` : ''}
    ${k.plain ? '' : usesHtml(e, path, false) + rollsHtml(e, vars)}
    ${!k.plain && e.effects?.length ? `<label class="cp-fx-line ${e.on === false ? 'off' : ''}" title="${e.on === false ? 'Switched off: these are not counted on your sheet' : 'Counted on your sheet. Untick to switch them off.'}"><input type="checkbox" data-bind="${path}.on" data-rerender ${e.on === false ? '' : 'checked'}> ${esc(effectsText(e.effects))}</label>` : ''}
    ${e.notes ? `<div class="cp-notes">${esc(e.notes)}</div>` : ''}</div>`;
}

function entryHtml(e, path, vars, i) {
  const k = kindOf(e);
  if (!editing.has(e)) return viewHtml(e, path, vars, k, i);
  return `<div class="note-card cp-entry cp-edit cp-${k.key}" data-cp-list="entries" data-cp-box="${i}" data-cp-kind="${k.key}">
    <div class="row cp-top">${grip('entries', i)}<input type="text" class="grow cp-name" data-bind="${path}.name" value="${esc(e.name || '')}" placeholder="Name">
      ${kindSelect(e, path)}
      <button class="btn small primary" data-cp-edit="${path}" title="Close the fields">Done</button>
      <button class="icon-btn" data-cp-copy="${path}" title="Make a copy of this box">⧉</button>
      <button class="icon-btn" data-cp-del="${path}" title="Remove">✕</button></div>
    ${k.plain ? '' : `<div class="row cp-item">
      ${k.level ? `<label class="small muted">Level <input type="number" class="num w3" min="0" max="9" data-bind="${path}.level" data-type="num" value="${esc(e.level ?? '')}"></label>` : ''}
      <label class="small muted grow" title="A short label of your own, shown beside the name">${esc(k.tag)} <input type="text" class="grow cp-tag" data-bind="${path}.tag" value="${esc(e.tag || '')}"></label></div>`}
    ${k.item ? itemHtml(e, path) : ''}
    ${k.plain ? '' : `${usesHtml(e, path, true)}
    <label class="small muted cp-roll-l" title="${esc(ROLL_HELP)}">Roll <span class="cp-help">?</span>
      <input type="text" class="full cp-roll" data-bind="${path}.roll" data-rerender value="${esc(e.roll || '')}" placeholder="1d20+@{str}; Damage: 2d6+3"></label>
    ${rollsHtml(e, vars)}
    <div class="row cp-fx"><span class="small muted" title="Bonuses this gives to the numbers on your sheet (AC, saves, attacks, skills…), as on the Buffs & Conditions tab. They count while the box is switched on.">Bonuses</span>
      <span class="grow small">${e.effects?.length ? esc(effectsText(e.effects)) : '<span class="muted">none</span>'}</span>
      <button class="btn small ghost" data-cp-fx="${path}">✦ ${e.effects?.length ? 'Change' : 'Add'}…</button></div>`}
    <textarea class="full" rows="6" data-bind="${path}.notes" placeholder="${esc(k.hint)}">${esc(e.notes || '')}</textarea></div>`;
}

/** The page's boxes, one section per kind that has any, in KINDS order. */
function sectionsHtml(p, at, vars) {
  return KINDS.map(k => {
    const mine = p.entries.map((e, i) => ({ e, i })).filter(x => kindOf(x.e) === k);
    if (!mine.length) return '';
    const lb = k.item ? itemsWeight(p) : 0;
    return `<section class="card">
      <div class="row cp-card-head"><h3 class="grow">${esc(k.plural)}${lb ? ` <small>${lb} lb</small>` : ''}</h3><button class="btn small" data-cp-add="${k.key}">＋ ${esc(k.name)}</button></div>
      <div class="note-grid">${mine.map(x => entryHtml(x.e, `customPages.${at}.entries.${x.i}`, vars, x.i)).join('')}</div></section>`;
  }).join('');
}

/** "＋ New page": blank, one of the ready-made pages, or a page file another player shared. Resolves with the page, or nothing. */
function choosePage() {
  return modal('New page', (body, close) => {
    body.innerHTML = `<p class="muted small">Start blank, or from the optional rules campaigns add most often. Everything on a page can be changed afterwards.</p>
      <div class="cp-templates">${PAGE_TEMPLATES.map(t => `<button class="btn cp-template" data-t="${t.key}"><b>${esc(t.name)}</b><span class="small muted">${esc(t.about)}</span></button>`).join('')}
        <label class="btn cp-template"><b>From a file…</b><span class="small muted">A page another player saved with Share.</span><input type="file" accept=".json,application/json" hidden></label></div>`;
    body.onclick = e => { const b = e.target.closest('[data-t]'); if (b) close(PAGE_TEMPLATES.find(t => t.key === b.dataset.t).make()); };
    body.querySelector('input[type=file]').onchange = async e => {
      try { close(importPage(JSON.parse(await e.target.files[0].text()))); }
      catch (err) { toast(err instanceof SyntaxError ? 'This is not a custom page file.' : err.message, 'err'); e.target.value = ''; }
    };
  });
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
      <div class="row subtab-bar"><div class="subtabs" role="tablist">${pills}</div><button class="btn small" data-cp-new title="Another page of your own">＋ New page</button></div>
      <section class="card cp-page">
        <div class="row cp-head"><input type="text" class="grow cp-title" data-bind="customPages.${at}.name" data-rerender value="${esc(p.name || '')}" placeholder="Name this page (Mythic, Boons, House rules…)">
          ${at > 0 ? '<button class="icon-btn" data-cp-move="-1" title="Move this page left">◀</button>' : ''}${at < pages.length - 1 ? '<button class="icon-btn" data-cp-move="1" title="Move this page right">▶</button>' : ''}
          <button class="btn small ghost" data-cp-share title="Save this page as a file another player can add with ＋ New page, From a file">Share</button>
          <button class="btn small ghost" data-cp-drop title="Delete this page and everything on it">Delete page</button></div>
        <div class="row cp-add"><span class="small muted">Add</span><button class="btn small ghost" data-cp-stat-add title="A number of your own to track or to use in rolls: a mythic tier, sanity 40 / 60, hero points">＋ Attribute</button>${KINDS.map(k => `<button class="btn small ghost" data-cp-add="${k.key}">＋ ${esc(k.name)}</button>`).join('')}</div>
        ${p.entries.length || (p.stats ||= []).length ? '' : '<p class="muted small cp-hint">Nothing on this page yet. An attribute is a number you track (a mythic tier, sanity, hero points); the rest are boxes with a description, dice to roll, uses or charges, and bonuses to your sheet.</p>'}
      </section>
      ${p.stats.length ? `<section class="card">
        <div class="row cp-card-head"><h3 class="grow">Attributes</h3><button class="btn small" data-cp-stat-add>＋ Attribute</button></div>
        ${p.stats.map((x, i) => statHtml(x, `customPages.${at}.stats.${i}`, i)).join('')}
        <div class="small muted res-note">An ability’s roll can use one as @{its name}. 📌 shows it on the Overview too.</div></section>` : ''}
      ${sectionsHtml(p, at, vars)}
      <section class="card">
        <h3>Page notes</h3>
        <textarea class="full cp-text" rows="6" data-bind="customPages.${at}.text" placeholder="The rules of this page, how you earn or spend things, anything to remember…">${esc(p.text || '')}</textarea>
      </section></div>`;

  const fields = () => [...body.querySelectorAll('input, select, textarea, button:not([disabled])')];
  // A field that redraws the tab on change would drop the keyboard: put it on the field the player was moving to.
  if (carry && Date.now() - carry.at < 500) {
    const { bind, index, select } = carry;
    setTimeout(() => {
      const el = bind ? fields().find(x => x.dataset.bind === bind) : fields()[index]; // a button has no path: it is found by its place
      if (el && document.activeElement !== el) { el.focus(); if (select) el.select?.(); }
    }, 0);
  }
  carry = null;
  body.addEventListener('keydown', ev => {
    if (ev.key === 'Escape') {
      const box = ev.target.closest('.cp-edit');
      if (!box) return;
      ev.target.blur(); // its change, if any, is saved first
      editing.delete(p.entries[+box.dataset.cpBox]);
      return changed({ rerender: true });
    }
    if (ev.key !== 'Tab' || !('rerender' in ev.target.dataset)) return;
    const index = fields().indexOf(ev.target) + (ev.shiftKey ? -1 : 1), next = fields()[index];
    if (next) carry = { bind: next.dataset.bind, index, at: Date.now(), select: true };
  });
  body.addEventListener('pointerdown', ev => {
    const to = ev.target.closest('[data-bind]'), now = document.activeElement;
    if (to && now !== to && now?.dataset && 'rerender' in now.dataset && body.contains(now)) carry = { bind: to.dataset.bind, at: Date.now() };
  });

  const entryAt = path => { const parts = path.split('.'), i = +parts.pop(), list = p[parts.pop()]; return { list, i, e: list[i] }; }; // an entry or a stat of this page
  body.addEventListener('click', async ev => {
    const t = ev.target.closest('[data-cp-page],[data-cp-new],[data-cp-add],[data-cp-del],[data-cp-drop],[data-cp-move],[data-cp-use],[data-cp-back],[data-cp-stat-add],[data-cp-step],[data-cp-edit],[data-cp-pin],[data-cp-copy],[data-cp-fx],[data-cp-share]');
    if (!t) return;
    const ds = t.dataset;
    if (ds.cpPage !== undefined) { state.customPage = +ds.cpPage; return changed({ rerender: true }); }
    if (ds.cpNew !== undefined) {
      const page = await choosePage();
      if (!page) return;
      pages.push(page);
      state.customPage = pages.length - 1;
      changed({ rerender: true });
      return $('.cp-title', document)?.focus();
    }
    if (ds.cpAdd !== undefined) {
      p.entries.push(blankEntry(ds.cpAdd));
      editing.add(p.entries[p.entries.length - 1]);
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
    if (ds.cpEdit) {
      const { e } = entryAt(ds.cpEdit);
      if (editing.has(e)) editing.delete(e); else editing.add(e);
      return changed({ rerender: true });
    }
    if (ds.cpPin) { const { e: x } = entryAt(ds.cpPin); x.pin = !x.pin; return changed({ rerender: true }); }
    if (ds.cpCopy) {
      const { list, i, e } = entryAt(ds.cpCopy);
      const copy = copyEntry(e);
      list.splice(i + 1, 0, copy);
      editing.delete(e); editing.add(copy);
      return changed({ rerender: true });
    }
    if (ds.cpFx) {
      const { e } = entryAt(ds.cpFx);
      const m = await editModifier({ name: e.name || kindOf(e).name, note: '', active: true, effects: structuredClone(e.effects || []).concat(e.effects?.length ? [] : [{ target: 'ac', value: 1, type: 'untyped' }]) });
      if (!m) return;
      e.effects = m.effects;
      if (e.effects.length && e.on === undefined) e.on = true;
      return changed({ rerender: true });
    }
    if (ds.cpShare !== undefined) {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(exportPage(p), null, 1)], { type: 'application/json' }));
      a.download = (pageName(p, at).replace(/[^a-zA-Z0-9 _-]/g, '') || 'page') + '.page.json';
      a.click();
      return toast('Saved as a file. Another player adds it with ＋ New page, From a file.');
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
      const n = p.entries.length + p.stats.length;
      if (!await confirmBox(`Delete the page “${pageName(p, at)}”${n ? ` and the ${n} thing${n === 1 ? '' : 's'} on it` : ''}?`, 'Delete page')) return;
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
      if (ds.cpUse) toast(`${e.name || kindOf(e).name}: ${left} left${e.rest !== false ? ' today' : ''}`);
    }
  });
  body.addEventListener('dblclick', ev => {
    const box = ev.target.closest('.cp-view');
    if (!box || ev.target.closest('button')) return;
    editing.add(p.entries[+box.dataset.cpBox]);
    changed({ rerender: true });
  });

  // Moving a box or an attribute: drag its grip onto another one (a box of the same kind), and it takes that one's place.
  let from = null; // {list: 'entries' | 'stats', i}
  const rows = () => [...body.querySelectorAll('[data-cp-list]')];
  const clear = () => rows().forEach(b => b.classList.remove('cp-dragging', 'cp-drop'));
  const target = ev => {
    const row = ev.target.closest?.('[data-cp-list]');
    if (!row || !from || row.dataset.cpList !== from.list || +row.dataset.cpBox === from.i) return null;
    return from.list === 'stats' || row.dataset.cpKind === kindOf(p.entries[from.i]).key ? row : null;
  };
  body.addEventListener('dragstart', ev => {
    const g = ev.target.closest?.('[data-cp-grip]');
    if (!g) return;
    const [list, i] = g.dataset.cpGrip.split('.');
    from = { list, i: +i };
    const row = g.closest('[data-cp-list]');
    ev.dataTransfer.effectAllowed = 'move';
    ev.dataTransfer.setData('text/plain', p[list][+i]?.name || '');
    ev.dataTransfer.setDragImage(row, 16, 16);
    requestAnimationFrame(() => row.classList.add('cp-dragging'));
  });
  body.addEventListener('dragover', ev => {
    const row = target(ev);
    if (!row) return;
    ev.preventDefault();
    rows().forEach(b => b.classList.toggle('cp-drop', b === row));
  });
  body.addEventListener('dragend', () => { from = null; clear(); });
  body.addEventListener('drop', ev => {
    const row = target(ev);
    if (!row) return;
    ev.preventDefault();
    moveEntry(p[from.list], from.i, +row.dataset.cpBox);
    from = null;
    changed({ rerender: true });
  });
}
