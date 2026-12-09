// The sheet's Custom tab: pages the player makes for a campaign's own rules (mythic powers, boons, sanity, hero points...).
// Each page is a pill; it holds abilities (name, a short label, uses a day, description) and a box of free notes.
// The save shape and the uses arithmetic are in ../custompages.js.
import { state, changed } from '../app.js';
import { esc, $, confirmBox, toast } from '../ui.js';
import { blankPage, blankEntry, usesMax, usesLeft, spendUse, pageName } from '../custompages.js';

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

const entryHtml = (e, path) => `<div class="note-card cp-entry ${usesMax(e) && !usesLeft(e) ? 'spent' : ''}">
    <div class="row"><input type="text" class="grow cp-name" data-bind="${path}.name" value="${esc(e.name || '')}" placeholder="Name">
      <input type="text" class="cp-tag" data-bind="${path}.tag" value="${esc(e.tag || '')}" placeholder="Label" title="A short label of your own: Mythic, Boon, Swift action, Passive…">
      <button class="icon-btn" data-cp-del="${path}" title="Remove">✕</button></div>
    ${usesHtml(e, path)}
    <textarea class="full" rows="5" data-bind="${path}.notes" placeholder="What it does">${esc(e.notes || '')}</textarea></div>`;

export function renderCustomPages(body, c) {
  const pages = (c.customPages ||= []);
  if (!(state.customPage >= 0 && state.customPage < pages.length)) state.customPage = Math.max(0, pages.length - 1);
  const at = state.customPage, p = pages[at];
  const pills = pages.map((x, i) => `<button class="subtab ${i === at ? 'active' : ''}" role="tab" data-cp-page="${i}">${esc(pageName(x, i))}${x.entries?.length ? ` <span class="count">${x.entries.length}</span>` : ''}</button>`).join('');
  body.innerHTML = !p ? `<section class="card cp-empty">
      <h3>Your own pages</h3>
      <p class="muted">For anything your campaign adds to the rules: mythic powers, boons from the GM, a sanity or corruption track, house rules, homebrew abilities.
        Make a page, name it, and add its abilities. Ones with uses a day get a counter that a rest refills.</p>
      <button class="btn primary" data-cp-new>＋ Add a page</button></section>`
    : `<div class="notes-tab custom-tab">
      <div class="row subtab-bar"><div class="subtabs" role="tablist">${pills}</div><button class="btn small ghost" data-cp-new title="Another page of your own">＋ New page</button></div>
      <section class="card">
        <div class="row cp-head"><input type="text" class="grow cp-title" data-bind="customPages.${at}.name" data-rerender value="${esc(p.name || '')}" placeholder="Name this page (Mythic, Boons, House rules…)">
          ${at > 0 ? '<button class="icon-btn" data-cp-move="-1" title="Move this page left">◀</button>' : ''}${at < pages.length - 1 ? '<button class="icon-btn" data-cp-move="1" title="Move this page right">▶</button>' : ''}
          <button class="btn small ghost" data-cp-drop title="Delete this page and everything on it">Delete page</button></div>
        <h3>Abilities <button class="btn small ghost" data-cp-add>＋ Add</button></h3>
        <div class="note-grid">${p.entries.length ? p.entries.map((e, i) => entryHtml(e, `customPages.${at}.entries.${i}`)).join('')
          : '<p class="muted small">Nothing here yet. Add an ability, boon or rule, and give it uses a day if it has them.</p>'}</div>
        <h3>Notes</h3>
        <textarea class="full cp-text" rows="8" data-bind="customPages.${at}.text" placeholder="The rules of this page, how you earn or spend things, anything to remember…">${esc(p.text || '')}</textarea>
      </section></div>`;

  const entryAt = path => { const i = +path.split('.').pop(); return { list: p.entries, i, e: p.entries[i] }; };
  body.addEventListener('click', async ev => {
    const t = ev.target.closest('[data-cp-page],[data-cp-new],[data-cp-add],[data-cp-del],[data-cp-drop],[data-cp-move],[data-cp-use],[data-cp-back]');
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
    if (ds.cpDel) {
      const { list, i, e } = entryAt(ds.cpDel);
      // An entry you just added and never filled in goes without asking.
      if ((e.name || e.notes || e.tag) && !await confirmBox(`Remove ${e.name ? `“${e.name}”` : 'this entry'}?`, 'Remove')) return;
      list.splice(i, 1);
      return changed({ rerender: true });
    }
    if (ds.cpDrop !== undefined) {
      const full = p.entries.length || p.text || p.name;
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
