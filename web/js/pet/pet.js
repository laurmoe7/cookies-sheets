// Cookie, the rude thrush who sits at the bottom of the sidebar and comments on what you do.
// facts.js notices what changed on the sheet, lines.js says what he thinks of it, and this file draws him,
// decides whether he bothers to speak (options, cooldown, priority), and plays his faces and moves.
import { COOKIE_HTML } from './art.js';
import { facts, diffFacts } from './facts.js';
import { pickLine, bleep, sprinkleMalaka } from './lines.js';
import { options, volume } from '../options.js';
import { initDrag, placeBubble } from './drag.js';

// Faces use the same data attributes as the Pet Shopper bird: eyes, mouth (the beak), arms and extras.
const FACES = {
  smug: { eyes: 'open', mouth: 'smile', arms: 'idle', x: [] },
  laugh: { eyes: 'happy', mouth: 'open', arms: 'pat', x: [] },
  sneer: { eyes: 'squint', mouth: 'wavy', arms: 'idle', x: [] },
  shock: { eyes: 'open', mouth: 'o', arms: 'cover', x: ['shock'] },
  cute: { eyes: 'sparkle', mouth: 'smile', arms: 'cover', x: [] },
  huff: { eyes: 'closed', mouth: 'o', arms: 'idle', x: ['steam'] },
  shrug: { eyes: 'open', mouth: 'wavy', arms: 'scratch', x: ['question'] },
  nervous: { eyes: 'open', mouth: 'wavy', arms: 'cover', x: ['sweat'] },
  scratch: { eyes: 'open', mouth: 'wavy', arms: 'scratch', x: [] },
  mad: { eyes: 'squint', mouth: 'open', arms: 'clench', x: [] },
  wink: { eyes: 'wink', mouth: 'smile', arms: 'idle', x: [] },
  dead: { eyes: 'xx', mouth: 'o', arms: 'rest', x: [] },
  dizzy: { eyes: 'dizzy', mouth: 'wavy', arms: 'idle', x: [] },
  evil: { eyes: 'evil', mouth: 'smile', arms: 'rub', x: [] },
  fakecry: { eyes: 'teary', mouth: 'wavy', arms: 'eyerub', x: [] },
  shifty: { eyes: 'open', mouth: 'wavy', arms: 'idle', x: ['sweat'] },
  sulk: { eyes: 'closed', mouth: 'wavy', arms: 'cover', x: [] },
  gloat: { eyes: 'evil', mouth: 'open', arms: 'cheer', x: [] },
  snack: { eyes: 'happy', mouth: 'smile', arms: 'eat', x: [] },
  lighting: { eyes: 'squint', mouth: 'smile', arms: 'hold', x: [] },
  panic: { eyes: 'open', mouth: 'o', arms: 'cover', x: ['shock', 'sweat'] },
};
const EXTRAS = ['steam', 'question', 'sweat', 'shock'];

// What each kind of event looks like and how much he cares. `prio` 4+ always gets a line; lower ones depend on how chatty he is.
const REACT = {
  hello: { prio: 5, face: 'smug', move: 'hop' },
  welcome_new: { prio: 5, face: 'laugh', move: 'wiggle' },
  dead: { prio: 5, face: 'gloat', move: 'boogie' },
  downed: { prio: 4, face: 'laugh', move: 'wiggle' },
  revived: { prio: 4, face: 'sneer', move: 'bob' },
  'level-up': { prio: 4, face: 'sneer', move: 'peek' },
  'level-down': { prio: 3, face: 'laugh', move: 'wiggle' },
  'big-hit': { prio: 3, face: 'laugh', move: 'twirl' },
  'hp-low': { prio: 3, face: 'mad', move: 'bob' },
  'hp-loss': { prio: 2, face: 'smug', move: 'bob' },
  'hp-heal': { prio: 1, face: 'sneer', move: '' },
  'full-heal': { prio: 2, face: 'sneer', move: '' },
  'temp-hp': { prio: 1, face: 'smug', move: '' },
  nonlethal: { prio: 1, face: 'smug', move: '' },
  cast: { prio: 2, face: 'sneer', move: 'bob' },
  rest: { prio: 2, face: 'huff', move: '' },
  'pool-spend': { prio: 1, face: 'smug', move: '' },
  'pool-regain': { prio: 1, face: 'smug', move: '' },
  summon: { prio: 3, face: 'shock', move: 'peek' },
  'summon-dead': { prio: 2, face: 'wink', move: 'wiggle' },
  'summon-gone': { prio: 1, face: 'smug', move: '' },
  'summon-hurt-big': { prio: 2, face: 'laugh', move: 'wiggle' },
  'summon-heal-big': { prio: 2, face: 'sneer', move: '' },
  'comp-dead': { prio: 5, face: 'laugh', move: 'boogie' },
  'comp-down': { prio: 4, face: 'laugh', move: 'wiggle' },
  'comp-hurt-big': { prio: 3, face: 'laugh', move: 'twirl' },
  'comp-heal-big': { prio: 3, face: 'sneer', move: 'bob' },
  companion: { prio: 3, face: 'evil', move: 'sniff' },
  item: { prio: 2, face: 'cute', move: 'peek' },
  'item-gone': { prio: 2, face: 'cute', move: '' },
  feat: { prio: 2, face: 'sneer', move: '' },
  trait: { prio: 1, face: 'shrug', move: '' },
  'gold-up': { prio: 2, face: 'cute', move: 'bob' },
  rich: { prio: 3, face: 'cute', move: 'hop' },
  'gold-down': { prio: 3, face: 'cute', move: '' },
  splurge: { prio: 3, face: 'panic', move: 'wiggle' },
  'buff-on': { prio: 1, face: 'sneer', move: '' },
  'buff-off': { prio: 1, face: 'smug', move: '' },
  'ability-hurt': { prio: 2, face: 'laugh', move: 'wiggle' },
  xp: { prio: 1, face: 'smug', move: '' },
  portrait: { prio: 2, face: 'laugh', move: 'wiggle' },
  refuse: { prio: 5, face: 'laugh', move: 'hophop' },
  notes: { prio: 2, face: 'sneer', move: 'peek' },
  'notes-erased': { prio: 2, face: 'laugh', move: 'wiggle' },
  'portrait-changed': { prio: 3, face: 'laugh', move: 'twirl' },
  'portrait-removed': { prio: 2, face: 'sneer', move: '' },
  'icon-changed': { prio: 2, face: 'wink', move: 'peek' },
  lookup: { prio: 2, face: 'sneer', move: 'bob' },
  'lookup-rule': { prio: 2, face: 'sneer', move: 'bob' },
  search: { prio: 2, face: 'shifty', move: '' },
  'search-rules': { prio: 2, face: 'sneer', move: '' },
  poke: { prio: 5, face: 'mad', move: 'wiggle' },
  drag: { prio: 4, face: 'shock', move: 'wiggle' },
  dock: { prio: 4, face: 'smug', move: 'hop' },
  'poke-many': { prio: 5, face: 'mad', move: 'hophop' },
  idle: { prio: 1, face: 'smug', move: 'sniff' },
  prank: { prio: 1, face: 'wink', move: 'wiggle' },
  steal: { prio: 1, face: 'shifty', move: 'peek' },
  boast: { prio: 1, face: 'gloat', move: 'bob' },
  threat: { prio: 1, face: 'evil', move: 'hopsmall' },
  complain: { prio: 1, face: 'sulk', move: 'shuffle' },
  cig: { prio: 1, face: 'huff', move: '' },
  late: { prio: 1, face: 'sneer', move: '' },
  morning: { prio: 1, face: 'huff', move: '' },
  back: { prio: 3, face: 'sneer', move: 'hop' },
  hover: { prio: 3, face: 'sneer', move: '' },
  'theme-tome': { prio: 5, face: 'wink', move: 'peek' },
  'theme-dark': { prio: 5, face: 'sneer', move: '' },
  'bleep-on': { prio: 5, face: 'mad', move: 'hophop' },
  'bleep-off': { prio: 5, face: 'gloat', move: 'boogie' },
  'quiet-on': { prio: 5, face: 'mad', move: 'wiggle' },
  'chatty-on': { prio: 5, face: 'evil', move: 'hop' },
};
// Some things he mentions at most this often (ms), so typing in the notes or searching does not make him nag.
const TYPE_GAP = { notes: 45000, 'notes-erased': 45000, lookup: 20000, 'lookup-rule': 20000, search: 25000, 'search-rules': 25000, 'portrait-changed': 15000, 'icon-changed': 15000, drag: 12000, dock: 12000 };
const lastType = {};
const typeReady = key => !TYPE_GAP[key] || Date.now() - (lastType[key] || 0) >= TYPE_GAP[key];
// How likely a line is at each chattiness, and the quiet gap he leaves between lines (ms).
const TALK = { quiet: { odds: 0.3, gap: 45000 }, normal: { odds: 0.75, gap: 10000 }, chatty: { odds: 1, gap: 3500 } };

let drag = null;
let wrap, pet, bubble, bubbleTimer, faceTimer, moveTimer, moving = '';
let settled = null, debounce = null, lastSpoke = 0, lastPrio = 0, pokes = [], idleTimer = null, name = '';

const reduce = () => options().motion === false || matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Builds Cookie inside `slot` (an element in the sidebar) and starts listening for option changes. */
export function mountPet(slot) {
  wrap = slot;
  wrap.innerHTML = COOKIE_HTML + '<div id="cookie-bubble" class="cookie-bubble" role="status" aria-live="polite" hidden></div>';
  pet = wrap.querySelector('#cookie');
  bubble = wrap.querySelector('#cookie-bubble');
  drag = initDrag(wrap, pet, bubble, { onDrop: () => sayKey('drag', 4), onDock: () => sayKey('dock', 4) });
  pet.addEventListener('click', () => { if (!drag.justDragged()) poke(); });
  bubble.addEventListener('click', () => { hush(); flipOff(); });
  document.addEventListener('optionschange', refreshOptions);
  document.addEventListener('cookie-refuse', () => { const l = pickLine('refuse', baseVars()); if (l) speak(l, 5, 'refuse'); });
  refreshOptions();
  face('smug');
  addEventListener('pointermove', follow, { passive: true });
  let hoverTimer;
  pet.addEventListener('pointerenter', () => { hoverTimer = setTimeout(() => sayKey('hover', 3), 3200); });
  pet.addEventListener('pointerleave', () => clearTimeout(hoverTimer));
  let away = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') away = Date.now();
    else if (away && Date.now() - away > 120000) { away = 0; setTimeout(() => sayKey('back', 3), 700); }
  });
  scheduleMoves();
}

let prevOpts = null;
/** He has opinions about the settings you change. */
function remarkOnOptions(o) {
  const was = prevOpts;
  prevOpts = { theme: o.theme, swear: o.cookieSwear, talk: o.cookieTalk };
  if (!was) return;
  const key = o.theme !== was.theme ? (o.theme === 'tome' ? 'theme-tome' : 'theme-dark')
    : o.cookieSwear !== was.swear ? (o.cookieSwear === 'bleep' ? 'bleep-on' : 'bleep-off')
      : o.cookieTalk !== was.talk && o.cookieTalk !== 'normal' ? (o.cookieTalk === 'quiet' ? 'quiet-on' : 'chatty-on') : '';
  if (key) setTimeout(() => sayLine(key), 450);
}

function refreshOptions() {
  if (!wrap) return;
  remarkOnOptions(options());
  const on = options().cookie;
  wrap.hidden = !on;
  clearTimeout(idleTimer);
  if (on) scheduleIdle(); else hush();
}

function hush() { bubble.hidden = true; clearTimeout(bubbleTimer); }

// His raised wing with the middle feather up, drawn in place of his right arm. The hand is the 0..40 x 0..62 box (shoulder at the
// bottom middle); the margin around it holds the whoosh lines that flash when he shoves it at you.
const FLIP_SVG = '<svg viewBox="-12 -8 64 72" width="100%" height="100%" aria-hidden="true">'
  + '<g class="flip-whoosh"><path d="M-3 4 q-6 15 0 30"/><path d="M-9 12 q-3 8 0 15"/><path d="M43 4 q6 15 0 30"/><path d="M49 12 q3 8 0 15"/></g>'
  + '<path class="flip-wing" d="M11 40 Q9.5 55 13 62 l3.5 -3 l3.5 4 l3.5 -4 l3.5 3 Q30.5 55 29 40 Z"/><path class="flip-line" d="M24.5 45 q2.5 7 1.5 13"/>'
  + '<rect class="flip-wing" x="15.5" y="1" width="9" height="31" rx="4.5"/><rect class="flip-hi" x="17.2" y="5.5" width="2.2" height="15" rx="1.1"/><path class="flip-line" d="M17.3 6.5 q2.7 -2.9 5.4 0"/>'
  + '<ellipse class="flip-wing" cx="10.5" cy="28.5" rx="4.6" ry="4.2"/><ellipse class="flip-wing" cx="29.5" cy="28.5" rx="4.6" ry="4.2"/>'
  + '<rect class="flip-wing" x="5.5" y="27" width="29" height="16" rx="7"/><ellipse class="flip-hi" cx="11" cy="31.5" rx="2.8" ry="1.8"/>'
  + '<path class="flip-line" d="M15.5 28 v5 M24.5 28 v5"/></svg>';
const FLIP_MS = 2600; // keep in step with the cookie-flip animations in pet.css
let flipTimers = [];

/** A wet blown raspberry (only when "Cookie's squawks" is on): a buzzing low note that flutters, then dies off. */
function raspberry() {
  if (!options().cookieSound || volume() === 0) return;
  try {
    audio ||= new AudioContext();
    const t = audio.currentTime, len = 0.55;
    const o = audio.createOscillator(), lfo = audio.createOscillator(), depth = audio.createGain(), g = audio.createGain(), lp = audio.createBiquadFilter();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(118, t);
    o.frequency.exponentialRampToValueAtTime(82, t + len);
    lfo.type = 'square'; lfo.frequency.setValueAtTime(28, t); // the lips flapping
    depth.gain.value = 0.5;
    lp.type = 'lowpass'; lp.frequency.value = 900; lp.Q.value = 4;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.11 * volume(), t + 0.03);
    g.gain.setValueAtTime(0.11 * volume(), t + len * 0.7);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    lfo.connect(depth).connect(g.gain);
    o.connect(lp).connect(g).connect(audio.destination);
    o.start(t); lfo.start(t); o.stop(t + len + 0.02); lfo.stop(t + len + 0.02);
  } catch { /* no audio available */ }
}

/**
 * You dismissed his speech bubble, so he flips you off: squints and winds up, shoves the wing at you (it swells as if coming
 * through the screen) with a raspberry, pumps it twice while grinning, winks, and pulls it back.
 */
function flipOff() {
  if (!options().cookie) return;
  flipTimers.forEach(clearTimeout); flipTimers = [];
  const at = (ms, fn) => flipTimers.push(setTimeout(fn, ms));
  const pose = (key, ms) => { face(key, ms); pet.dataset.arms = 'idle'; }; // the face's own arms would fight the wing
  if (reduce()) { pose('evil', 2000); return; } // props are hidden with motion off; the glare is enough
  wrap.querySelectorAll('.cookie-prop.flip').forEach(e => e.remove());
  pose('sneer', FLIP_MS);
  pet.classList.add('flipping');
  prop('flip', FLIP_MS, {}, FLIP_SVG);
  at(300, () => { pose('gloat', FLIP_MS); raspberry(); });
  at(1750, () => pose('wink', FLIP_MS));
  at(FLIP_MS, () => { pet.classList.remove('flipping'); face('smug'); });
}

/** @param {string} key A name in FACES. */
function face(key, ms = 0) {
  const f = FACES[key] || FACES.smug;
  pet.dataset.eyes = f.eyes;
  pet.dataset.mouth = f.mouth;
  pet.dataset.arms = f.arms;
  for (const x of EXTRAS) pet.classList.toggle('x-' + x, f.x.includes(x));
  clearTimeout(faceTimer);
  if (ms) faceTimer = setTimeout(() => face('smug'), ms);
}

/** Plays one of the bird's CSS moves (hop, wiggle, bob, peek, sniff...) for a moment. */
function move(cls, ms = 900) {
  if (!cls || reduce()) return;
  if (moving) pet.classList.remove(moving);
  moving = cls;
  pet.classList.remove(cls);
  void pet.offsetWidth;
  pet.classList.add(cls);
  clearTimeout(moveTimer);
  moveTimer = setTimeout(() => { pet.classList.remove(cls); if (moving === cls) moving = ''; }, ms);
}

/** A short bird chirp made with the Web Audio API (only when "Cookie's squawks" is on). */
let audio;
function squawk() {
  if (!options().cookieSound || volume() === 0) return;
  try {
    audio ||= new AudioContext();
    const t = audio.currentTime;
    for (let i = 0; i < 2 + Math.floor(Math.random() * 2); i++) {
      const o = audio.createOscillator(), g = audio.createGain();
      const f = 1500 + Math.random() * 900, s = t + i * 0.11;
      o.type = 'square';
      o.frequency.setValueAtTime(f, s);
      o.frequency.exponentialRampToValueAtTime(f * (1.4 + Math.random() * 0.5), s + 0.07);
      g.gain.setValueAtTime(0.0001, s);
      g.gain.exponentialRampToValueAtTime(0.045 * volume(), s + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, s + 0.09);
      o.connect(g).connect(audio.destination);
      o.start(s); o.stop(s + 0.1);
    }
  } catch { /* no audio available */ }
}

/** Shows a line in the speech bubble and moves the beak while it is up. */
function speak(line, prio, key) {
  const r = REACT[key] || REACT.idle;
  let text = line.text;
  text = sprinkleMalaka(text); // his favourite word, added to a line here and there
  if (options().cookieSwear === 'bleep') text = bleep(text);
  bubble.textContent = text;
  bubble.classList.toggle('action', text.startsWith('*'));
  bubble.hidden = true;
  void bubble.offsetWidth;
  bubble.hidden = false;
  placeBubble();
  const ms = Math.min(9000, 2600 + text.length * 62);
  const cuteFace = line.cute ? (Math.random() < 0.4 ? 'fakecry' : 'cute') : r.face;
  face(cuteFace, ms);
  move(r.move);
  pet.dataset.mouth = 'chew';
  setTimeout(() => { if (pet.dataset.mouth === 'chew') pet.dataset.mouth = FACES[cuteFace].mouth; }, Math.min(ms, 1500));
  squawk();
  clearTimeout(bubbleTimer);
  bubbleTimer = setTimeout(() => { bubble.hidden = true; }, ms);
  lastSpoke = Date.now(); lastPrio = prio; lastType[key] = Date.now();
}

/** Whether Cookie can be bothered to speak about something of this importance right now. */
function willSpeak(prio) {
  const o = options();
  if (!o.cookie) return false;
  if (prio >= 4) return true;
  const t = TALK[o.cookieTalk] || TALK.normal;
  const since = Date.now() - lastSpoke;
  if (!bubble.hidden && prio <= lastPrio) return false;
  if (since < (prio >= 3 ? t.gap / 3 : t.gap)) return false;
  return Math.random() < t.odds * (prio >= 3 ? 1 : 0.8);
}

/** Values for {name}, {cls}, {race} and {level} in any line, from the open character. */
function baseVars(extra = {}) {
  const v = { name, cls: settled?.cls, race: settled?.race, level: settled?.level };
  for (const [k, x] of Object.entries(extra)) if (x != null) v[k] = x;
  return v;
}

/** Maps an event from facts.js to the key of its lines. */
function lineKey(ev) {
  if (ev.type === 'cast') return ev.spell ? 'cast' : 'cast-generic';
  if (ev.type === 'item') return ev.kind === 'weapon' ? 'item-weapon' : ev.kind === 'armor' ? 'item-armor' : 'item';
  return ev.type;
}

/** Says something about one event (the most important one in a batch), if he feels like it. */
function react(events) {
  if (!options().cookie || !events.length) return;
  const ev = events.reduce((best, e) => ((REACT[e.type]?.prio || 0) > (REACT[best.type]?.prio || 0) ? e : best));
  const r = REACT[ev.type];
  if (!r || !willSpeak(r.prio)) return;
  const key = lineKey(ev);
  if (!typeReady(key)) return;
  const line = pickLine(key, baseVars({ n: ev.amount, item: ev.name, spell: ev.spell, summon: ev.name, hp: ev.hp, con: ev.con, level: ev.level, max: ev.max }));
  if (line) speak(line, r.prio, REACT[key] ? key : ev.type);
}

/** Called after every change to the sheet. Looks at what changed once typing has paused. */
export function observe(char, derived) {
  if (!wrap || !char) return;
  clearTimeout(debounce);
  debounce = setTimeout(() => {
    const now = facts(char, derived);
    name = char.name || '';
    if (settled) react(diffFacts(settled, now));
    settled = now;
  }, 650);
}

/** A character was opened or created: remember its state without reacting to it, and say hello. */
export function opened(char, derived, isNew = false) {
  if (!wrap || !char) return;
  clearTimeout(debounce);
  name = char.name || '';
  settled = facts(char, derived);
  pokes = [];
  setTimeout(() => react([{ type: isNew ? 'welcome_new' : 'hello' }]), 900);
}

function poke() {
  if (!options().cookie) return;
  const now = Date.now();
  pokes = pokes.filter(t => now - t < 6000).concat(now);
  const many = pokes.length >= 4;
  const line = pickLine(many ? 'poke-many' : 'poke', baseVars());
  if (line) speak(line, 5, many ? 'poke-many' : 'poke');
}

/** Now and then, with nothing happening, he mutters something. */
/** Which kind of mutter fits right now (night and morning remarks, theft jokes only when there is something to steal). */
function idleKey() {
  const h = new Date().getHours();
  const pool = ['idle', 'idle', 'prank', 'boast', 'threat', 'complain', 'cig'];
  if (settled && (settled.gear.length || settled.weapons.length)) pool.push('steal', 'steal');
  if (h < 5 || h >= 23) pool.push('late', 'late', 'late'); else if (h < 9) pool.push('morning', 'morning');
  return pool[Math.floor(Math.random() * pool.length)];
}

/** Now and then, with nothing happening, he mutters something. */
function scheduleIdle() {
  clearTimeout(idleTimer);
  if (!options().cookie) return;
  const t = TALK[options().cookieTalk] || TALK.normal;
  idleTimer = setTimeout(() => {
    if (document.visibilityState === 'visible' && Date.now() - lastSpoke > t.gap * 3 && options().cookieTalk !== 'quiet') {
      const key = idleKey();
      const pick = key === 'steal' ? [...settled.gear, ...settled.weapons][Math.floor(Math.random() * (settled.gear.length + settled.weapons.length))] : '';
      const line = pickLine(key, baseVars({ item: pick }));
      if (line) speak(line, 1, REACT[key] ? key : 'idle');
    }
    scheduleIdle();
  }, t.gap * (8 + Math.random() * 8));
}

// ---------- idle animations: things he does when nothing is happening (no words) ----------
let lookLock = 0, lastPointer = 0, movesTimer = null, tidy = [];
/** Points his pupils (in drawing units). */
function look(x, y) { pet.style.setProperty('--look-x', x + 'px'); pet.style.setProperty('--look-y', y + 'px'); pet.classList.add('looking'); }
const later = (ms, fn) => { const t = setTimeout(fn, ms); tidy.push(t); return t; };

/** His eyes follow the mouse a little, unless an idle move is steering them. */
function follow(e) {
  if (!pet || Date.now() < lookLock || Date.now() - lastPointer < 90 || !options().cookie) return;
  lastPointer = Date.now();
  const r = pet.getBoundingClientRect();
  const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height * 0.6);
  const d = Math.hypot(dx, dy) || 1, k = Math.min(1, d / 220);
  look(+(dx / d * 3.4 * k).toFixed(2), +(dy / d * 2.4 * k).toFixed(2));
}

/** Steers the eyes through a list of [x, y, ms] stops, then hands them back to the mouse. */
function glance(stops) {
  let t = 0;
  for (const [x, y, ms] of stops) { later(t, () => look(x, y)); t += ms; }
  lookLock = Date.now() + t + 200;
  return t;
}

/** A little prop (smoke ring, ash, spit) floating near his beak; `cls` picks its look in pet.css. */
function prop(cls, ms, style = {}, html = '') {
  const e = document.createElement('i');
  e.className = 'cookie-prop ' + cls;
  e.innerHTML = html;
  Object.assign(e.style, style);
  wrap.appendChild(e);
  setTimeout(() => e.remove(), ms);
}

/** Names of the idle moves below, in the same order (shown in the developer tool). */
export const IDLE_NAMES = ['blink', 'look around', 'roll eyes', 'long drag', 'yawn', 'scratch', 'tap feet', 'sway', 'sniff', 'flick ash', 'sit down', 'glare', 'peek', 'nod off', 'smoke ring', 'flick ash', 'light up', 'spit', 'tantrum', 'strut', 'boogie', 'twirl', 'roll about', 'stare you down', 'wink', 'scheme', 'play dead', 'fake cry', 'get dizzy', 'shifty look', 'sulk', 'gloat', 'eat a cookie', 'take a poop'];

const IDLE_MOVES = [
  () => { face('smug'); pet.dataset.eyes = 'closed'; later(180, () => { pet.dataset.eyes = 'open'; }); return 300; },                       // blink
  () => glance([[-3.4, 0, 700], [3.4, 0, 900], [0, 1.5, 300]]),                                                                          // look around
  () => glance([[0, -3, 500], [3.4, -2, 400], [0, 2, 500], [0, 0, 100]]),                                                               // roll his eyes
  () => { face('huff', 2200); pet.classList.add('puff'); later(2400, () => pet.classList.remove('puff')); return 2400; },                // a long drag
  () => { face('huff', 1500); pet.dataset.mouth = 'o'; move('bob', 1400); return 1500; },                                             // a yawn
  () => { face('scratch', 1800); return 1800; },                                                                                         // scratches himself
  () => { move('shuffle', 1500); return 1500; },                                                                                         // taps his feet
  () => { move('rocksmall', 1300); return 1300; },                                                                                       // sways
  () => { face('sneer', 1700); move('sniff', 1700); return 1700; },                                                                      // sniffs at you
  () => { move('hopsmall', 450); return 450; },                                                                                          // flicks his ash
  () => { move('sit', 2600); return 2600; },                                                                                             // sits down
  () => { face('sneer', 1500); pet.classList.add('eyesquint'); later(1400, () => pet.classList.remove('eyesquint')); return 1500; },   // glares at you
  () => { move('peek', 1400); return 1400; },                                                                                            // peers about
  () => { face('smug'); pet.dataset.eyes = 'closed'; later(1800, () => { face('shock', 700); move('hop', 500); }); return 2600; },       // nods off, wakes with a start
  () => { face('huff', 2400); later(500, () => { prop('ring', 1800); prop('ring r2', 2000, { animationDelay: '.35s' }); }); return 2400; },                  // blows a smoke ring
  () => { face('smug', 1600); move('hopsmall', 450); later(200, () => { prop('ash', 1300); prop('ash a2', 1300, { animationDelay: '.15s' }); }); return 1600; }, // flicks his ash
  () => {                                                                                                                              // flicks his lighter and lights up
    face('lighting', 1500);
    pet.classList.add('lighter-on');                       // the lighter is in his hand (drawn in his arm) for as long as the pose lasts
    later(1500, () => pet.classList.remove('lighter-on'));
    later(650, () => { pet.classList.add('puff'); });
    later(1600, () => { pet.classList.remove('puff'); face('huff', 1500); });
    return 3100;
  },                                                                       // lights up
  () => { face('sneer', 1200); pet.dataset.mouth = 'o'; later(250, () => prop('spit', 800)); return 1200; },                              // spits
  () => { face('mad', 2200); move('hophop', 1500); pet.classList.add('eyewide'); later(1400, () => pet.classList.remove('eyewide')); return 2200; }, // throws a tantrum
  () => { face('smug', 3000); move('waddle', 1800); return 3000; },                                                                     // struts
  () => { face('laugh', 1600); move('boogie', 1500); return 1600; },                                                                    // dances
  () => { face('smug', 1000); move('twirl', 800); return 1000; },                                                                       // twirls
  () => { face('sneer', 2400); move('roly', 2800); return 2800; },                                                                      // rolls about
  () => { face('mad', 2600); look(0, 1); lookLock = Date.now() + 2800; pet.classList.add('eyesquint'); later(1300, () => pet.classList.remove('eyesquint')); return 2600; }, // stares you down
  () => { face('wink', 1400); move('hopsmall', 450); return 1400; },                                                                    // winks at you
  () => { face('evil', 2600); move('bob', 1400); return 2600; },                                                                        // schemes, rubbing his wings
  () => { face('dead', 2200); move('sit', 2600); later(2200, () => { face('shock', 700); move('hop', 500); }); return 3000; },         // plays dead
  () => { face('fakecry', 2000); later(2000, () => face('laugh', 900)); return 3000; },                                                  // fake cries, then laughs
  () => { face('dizzy', 2200); move('roly', 2800); return 2800; },                                                                      // gets dizzy
  () => { face('shifty', 2400); return glance([[-3.4, 0, 500], [3.4, 0, 500], [-3.4, 0, 400], [3.4, 0, 500], [0, 0, 100]]); },          // looks around shiftily
  () => { face('sulk', 2400); return 2400; },                                                                                           // sulks
  () => { face('gloat', 1800); move('hop', 500); return 1800; },                                                                        // gloats
  () => {                                                                                                                              // eats a cookie, a bite at a time
    face('snack', 3600);
    prop('snack', 3500, {}, '<i class="snack-chips"></i>');
    later(400, () => { pet.dataset.mouth = 'chew'; });
    for (const [t, c] of [[900, 'c1'], [1700, 'c2'], [2500, 'c3']]) later(t, () => { prop('crumb ' + c, 700); prop('crumb ' + c + ' b', 700, { animationDelay: '.08s' }); });
    later(3000, () => { face('laugh', 600); });
    return 3600;
  },
  () => {                                                                                                                              // squats and leaves a little present on the floor
    face('mad', 1100); move('sit', 2600);
    later(1000, () => { prop('poop', 3700, {}, '<svg viewBox="0 -10 40 46" width="100%" height="100%" aria-hidden="true"><g class="stink"><path d="M12 -2 q-3 -3 0 -6 q3 -3 0 -6"/><path d="M20 -3 q-3 -3 0 -6 q3 -3 0 -6"/><path d="M28 -2 q-3 -3 0 -6 q3 -3 0 -6"/></g><path class="poop-body" d="M20 2 q5 2 4 6 q8 1 9 7 q7 2 6 9 q0 8 -19 8 q-19 0 -19 -8 q-1 -7 6 -9 q1 -6 9 -7 q-1 -4 4 -6z"/><path class="poop-line" d="M9 23 q11 5 22 0 M12 15 q8 4 16 0"/></svg>'); face('shock', 700); });
    later(1850, () => { face('smug', 1400); glance([[0, 3, 900], [3.4, 1, 300], [0, 0, 100]]); });
    return 3500;
  },
];

/** Plays idle move number `i` (for trying them out); with no number, a random one. */
export function idleMove(i = Math.floor(Math.random() * IDLE_MOVES.length)) {
  tidy.forEach(clearTimeout); tidy = [];
  pet.classList.remove('puff', 'eyesquint');
  return IDLE_MOVES[i]();
}

function scheduleMoves() {
  clearTimeout(movesTimer);
  if (!options().cookie) return;
  movesTimer = setTimeout(() => {
    const idle = document.visibilityState === 'visible' && bubble.hidden && Date.now() - lastSpoke > 3000;
    if (idle) {
      idleMove();
    }
    scheduleMoves();
  }, 5000 + Math.random() * 7000);
}

/**
 * Companions and summons report their own hit point changes here (the sheet's diff only sees the character).
 * @param {string} type 'comp-dead', 'comp-down', 'comp-hurt-big', 'comp-heal-big', 'summon-hurt-big' or 'summon-heal-big'.
 * @param {{pet?: string, summon?: string, n?: number}} vars
 */
export function event(type, vars = {}) {
  const r = REACT[type];
  if (!r || !options().cookie || !willSpeak(r.prio)) return;
  const line = pickLine(type, baseVars(vars));
  if (line) speak(line, r.prio, type);
}

/** Now and then comments on something (a page you opened): `chance` stays low so he does not nag. */
function sayKey(key, prio = 1, chance = 1, vars = {}) {
  if (!options().cookie || !typeReady(key) || Math.random() > chance || !willSpeak(prio)) return;
  const line = pickLine(key, baseVars(vars));
  if (line) speak(line, prio, REACT[key] ? key : 'idle');
}

/** An entry was opened in the side panel (a rule, spell, feat...): he has opinions about people who read. */
export function lookup(name, cat) {
  sayKey(/^(Rules?|Condition)$/i.test(cat || '') ? 'lookup-rule' : 'lookup', 2, 0.45, { item: name });
}

/** Something was typed into the Compendium or the Quick Rules filter. */
export function search(q, rules = false) {
  if (String(q || '').trim().length < 3) return;
  sayKey(rules ? 'search-rules' : 'search', 2, 0.4, { item: String(q).trim() });
}

/** A page or sheet tab was opened (names like 'view-compendium' or 'tab-gear'). */
export function view(key) { sayKey(key, 1, 0.3); }

/** Says a line for any event type right now, ignoring his mood, options and cooldown (for the developer tool). */
export function sayLine(type, vars = {}) {
  const key = type;
  const line = pickLine(key, baseVars({ name: name || 'Fumu', n: 7, item: 'Longsword', spell: 'Fireball', summon: 'Eagle', hp: -3, con: 12, max: 31, ...vars }));
  if (line) speak(line, 5, REACT[key] ? key : 'idle');
}

export { FACES, face, move };
