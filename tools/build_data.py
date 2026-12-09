"""Build data/pf1e.db (searchable compendium) and data/classes.json (level-up tables).

Sources (Open Game License content):
  tools/sources/psrd/*.db   - PSRD-Data (github.com/devonjones/PSRD-Data)
  tools/sources/spells.tsv  - community spell spreadsheet (github.com/sturlabragason/pathfinder_spells)

Run:  python tools/build_data.py
"""
import csv
import glob
import html
import json
import os
import re
import sqlite3
import sys

import archetypes
import companions
import creatures
import equipment
import extra_classes
import extra_drawbacks
import extra_entries
import racetraits
import fcb
import grants
import summons
from htmltable import parse_table

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'tools', 'sources')
OUT_DB = os.path.join(ROOT, 'data', 'pf1e.db')
OUT_CLASSES = os.path.join(ROOT, 'data', 'classes.json')
OUT_COMPANIONS = os.path.join(ROOT, 'data', 'companions.json')
OUT_SUMMONS = os.path.join(ROOT, 'data', 'summons.json')
OUT_CREATURES = os.path.join(ROOT, 'data', 'creatures.json')
OUT_EQUIPMENT = os.path.join(ROOT, 'data', 'equipment.json')
OUT_FCB = os.path.join(ROOT, 'data', 'fcb.json')
OUT_GRANTS = os.path.join(ROOT, 'data', 'grants.json')

# Book priority (earlier wins when the same entry appears twice)
BOOKS = ['cr', 'apg', 'acg', 'um', 'uc', 'ucampaign', 'arg', 'ue', 'gmg', 'ma', 'tech', 'mc', 'npc',
         'b1', 'b2', 'b3', 'b4', 'ogl']

TYPE_CATEGORY = {
    'spell': 'Spell', 'feat': 'Feat', 'trait': 'Trait', 'drawback': 'Trait',
    'racial_trait': 'Racial Trait', 'race': 'Race', 'class': 'Class',
    'class_archetype': 'Archetype', 'ability': 'Class Feature', 'skill': 'Skill',
    'item': 'Magic Item', 'affliction': 'Affliction', 'mythic_spell': 'Mythic Spell',
}
MONSTER_BOOKS = {'b1', 'b2', 'b3', 'b4', 'mc', 'npc'}
RULE_BOOKS = {'cr', 'apg', 'acg', 'um', 'uc', 'ucampaign', 'arg', 'gmg', 'ue'}
SKIP_ANCESTORS = {'class', 'spell', 'feat', 'race', 'item', 'creature', 'class_archetype', 'trait',
                  'mythic_spell', 'affliction', 'army', 'settlement', 'kingdom_resource', 'vehicle',
                  'haunt', 'trap', 'animal_companion'}

SKILLS = ['Acrobatics', 'Appraise', 'Bluff', 'Climb', 'Craft', 'Diplomacy', 'Disable Device', 'Disguise',
          'Escape Artist', 'Fly', 'Handle Animal', 'Heal', 'Intimidate', 'Knowledge', 'Linguistics',
          'Perception', 'Perform', 'Profession', 'Ride', 'Sense Motive', 'Sleight of Hand', 'Spellcraft',
          'Stealth', 'Survival', 'Swim', 'Use Magic Device']
KNOWLEDGES = ['arcana', 'dungeoneering', 'engineering', 'geography', 'history', 'local', 'nature',
              'nobility', 'planes', 'religion']

# Classes for the level-up calculator: (name, book, group, casting info or None)
# casting: stat, kind (prepared/spontaneous), list = spell-list class names, cl_offset, max spell level
CLASSES = [
    ('Barbarian', 'cr', 'Core', None),
    ('Bard', 'cr', 'Core', dict(stat='cha', kind='spontaneous', lists=['Bard'], cl_offset=0)),
    ('Cleric', 'cr', 'Core', dict(stat='wis', kind='prepared', lists=['Cleric'], cl_offset=0, domain=True)),
    ('Druid', 'cr', 'Core', dict(stat='wis', kind='prepared', lists=['Druid'], cl_offset=0, domain=True)),
    ('Fighter', 'cr', 'Core', None),
    ('Monk', 'cr', 'Core', None),
    ('Paladin', 'cr', 'Core', dict(stat='cha', kind='prepared', lists=['Paladin'], cl_offset=-3)),
    ('Ranger', 'cr', 'Core', dict(stat='wis', kind='prepared', lists=['Ranger'], cl_offset=-3)),
    ('Rogue', 'cr', 'Core', None),
    ('Sorcerer', 'cr', 'Core', dict(stat='cha', kind='spontaneous', lists=['Sorcerer', 'Wizard'], cl_offset=0)),
    ('Wizard', 'cr', 'Core', dict(stat='int', kind='prepared', lists=['Wizard', 'Sorcerer'], cl_offset=0, domain=True)),
    ('Alchemist', 'apg', 'Base', dict(stat='int', kind='prepared', lists=['Alchemist'], cl_offset=0, extracts=True)),
    ('Cavalier', 'apg', 'Base', None),
    ('Inquisitor', 'apg', 'Base', dict(stat='wis', kind='spontaneous', lists=['Inquisitor'], cl_offset=0)),
    ('Oracle', 'apg', 'Base', dict(stat='cha', kind='spontaneous', lists=['Oracle', 'Cleric'], cl_offset=0)),
    ('Summoner', 'apg', 'Base', dict(stat='cha', kind='spontaneous', lists=['Summoner'], cl_offset=0)),
    ('Witch', 'apg', 'Base', dict(stat='int', kind='prepared', lists=['Witch'], cl_offset=0, domain=True)),
    ('Magus', 'um', 'Base', dict(stat='int', kind='prepared', lists=['Magus'], cl_offset=0)),
    ('Gunslinger', 'uc', 'Base', None),
    ('Ninja', 'uc', 'Alternate', None),
    ('Samurai', 'uc', 'Alternate', None),
    ('Antipaladin', 'apg', 'Alternate', dict(stat='cha', kind='prepared', lists=['Antipaladin'], cl_offset=-3)),
    ('Arcanist', 'acg', 'Hybrid', dict(stat='int', kind='arcanist', lists=['Arcanist', 'Wizard', 'Sorcerer'], cl_offset=0)),
    ('Bloodrager', 'acg', 'Hybrid', dict(stat='cha', kind='spontaneous', lists=['Bloodrager'], cl_offset=-3)),
    ('Brawler', 'acg', 'Hybrid', None),
    ('Hunter', 'acg', 'Hybrid', dict(stat='wis', kind='spontaneous', lists=['Hunter', 'Druid', 'Ranger'], cl_offset=0)),
    ('Investigator', 'acg', 'Hybrid', dict(stat='int', kind='prepared', lists=['Investigator', 'Alchemist'], cl_offset=0, extracts=True)),
    ('Shaman', 'acg', 'Hybrid', dict(stat='wis', kind='prepared', lists=['Shaman'], cl_offset=0, domain=True)),
    ('Skald', 'acg', 'Hybrid', dict(stat='cha', kind='spontaneous', lists=['Skald', 'Bard'], cl_offset=0)),
    ('Slayer', 'acg', 'Hybrid', None),
    ('Swashbuckler', 'acg', 'Hybrid', None),
    ('Warpriest', 'acg', 'Hybrid', dict(stat='wis', kind='prepared', lists=['Warpriest', 'Cleric'], cl_offset=0)),
]


def clean(s):
    return re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', s or ''))).strip()


def norm(s):
    return re.sub(r'[^a-z0-9]', '', (s or '').lower())


def parse_int(s):
    s = (s or '').replace('–', '-').replace('—', '-').replace('−', '-')
    m = re.search(r'[+-]?\d+', s)
    return int(m.group()) if m else None


class Book:
    def __init__(self, key, path):
        self.key = key
        self.db = sqlite3.connect(path)
        self.db.row_factory = sqlite3.Row
        self.sections = {r['section_id']: dict(r) for r in self.db.execute('select * from sections')}
        self.children = {}
        for s in sorted(self.sections.values(), key=lambda s: s['lft']):
            self.children.setdefault(s['parent_id'], []).append(s['section_id'])
        self.spell_details = {r['section_id']: dict(r) for r in self.db.execute('select * from spell_details')}
        self.spell_lists = {}
        for r in self.db.execute('select * from spell_lists'):
            self.spell_lists.setdefault(r['section_id'], []).append((r['class'], r['level']))
        self.feat_types = {}
        for r in self.db.execute('select * from feat_types'):
            self.feat_types.setdefault(r['section_id'], []).append(r['feat_type'])
        self.class_details = {r['section_id']: dict(r) for r in self.db.execute('select * from class_details')}
        self.item_details = {r['section_id']: dict(r) for r in self.db.execute('select * from item_details')}
        self.skill_attrs = {r['section_id']: dict(r) for r in self.db.execute('select * from skill_attributes')}
        self.afflictions = {r['section_id']: dict(r) for r in self.db.execute('select * from affliction_details')}

    def ancestors(self, sid):
        p = self.sections[sid]['parent_id']
        while p is not None and p in self.sections:
            yield self.sections[p]
            p = self.sections[p]['parent_id']

    def subtree_text(self, sid):
        s = self.sections[sid]
        out = [s['name'] or '', s['description'] or '', clean(s['body'])]
        for c in self.children.get(sid, []):
            out.append(self.subtree_text(c))
        return ' '.join(x for x in out if x)

    # ---------- HTML rendering ----------
    def render(self, sid, depth=0):
        s = self.sections[sid]
        parts = []
        if depth > 0 and s['description'] and not s['body'] and not self.children.get(sid):
            # short labelled fields such as "Prerequisites: Str 13" are stored in description
            label = f'<b>{html.escape(s["name"])}:</b> ' if s['name'] else ''
            return f'<p class="field">{label}{s["description"].strip()}</p>'
        if depth > 0 and s['name'] and s['type'] != 'table':
            h = min(3 + depth, 6)
            parts.append(f'<h{h}>{html.escape(s["name"])}</h{h}>')
        if depth > 0 and s['description']:
            parts.append(f'<p><i>{s["description"]}</i></p>')
        if depth == 0:
            parts.append(self.stat_block(s))
        if s['description'] and depth == 0 and s['type'] not in ('spell',):
            parts.append(f'<p class="desc"><i>{s["description"]}</i></p>')
        if s['body']:
            parts.append(s['body'])
        for c in self.children.get(sid, []):
            parts.append(self.render(c, depth + 1))
        return ''.join(p for p in parts if p)

    def stat_block(self, s):
        sid = s['section_id']
        rows = []
        if s['type'] == 'spell' and sid in self.spell_details:
            d = self.spell_details[sid]
            school = d['school'] or ''
            if d['subschool_text']:
                school += f' ({d["subschool_text"]})'
            if d['descriptor_text']:
                school += f' [{d["descriptor_text"]}]'
            rows.append(('School', school))
            rows.append(('Level', d['level_text']))
            rows.append(('Casting Time', d['casting_time']))
            rows.append(('Components', d['component_text']))
            rows.append(('Range', d['range']))
            for e in self.db.execute('select name, description from spell_effects where section_id=?', (sid,)):
                rows.append((e['name'], e['description']))
            rows.append(('Duration', d['duration']))
            rows.append(('Saving Throw', d['saving_throw']))
            rows.append(('Spell Resistance', d['spell_resistance']))
        elif s['type'] == 'feat':
            types = self.feat_types.get(sid)
            if types:
                rows.append(('Type', ', '.join(types)))
        elif s['type'] == 'item' and sid in self.item_details:
            d = self.item_details[sid]
            for k in ('aura', 'cl', 'slot', 'price', 'weight'):
                rows.append((k.upper() if k == 'cl' else k.title(), d[k]))
        elif s['type'] == 'skill' and sid in self.skill_attrs:
            d = self.skill_attrs[sid]
            rows.append(('Ability', d['attribute']))
            rows.append(('Trained Only', 'Yes' if d['trained_only'] else 'No'))
            rows.append(('Armor Check Penalty', 'Yes' if d['armor_check_penalty'] else 'No'))
        elif s['type'] == 'class' and sid in self.class_details:
            d = self.class_details[sid]
            rows.append(('Alignment', d['alignment']))
            rows.append(('Hit Die', d['hit_die']))
        elif s['type'] == 'affliction' and sid in self.afflictions:
            d = self.afflictions[sid]
            for k in ('contracted', 'save', 'onset', 'frequency', 'effect', 'initial_effect', 'secondary_effect', 'cure', 'cost'):
                rows.append((k.replace('_', ' ').title(), d[k]))
        rows = [(k, v) for k, v in rows if v]
        if not rows:
            return ''
        return '<dl class="stat">' + ''.join(f'<dt>{html.escape(k)}</dt><dd>{v}</dd>' for k, v in rows) + '</dl>'


def load_books():
    books = []
    for key in BOOKS:
        path = os.path.join(SRC, 'psrd', f'book-{key}.db')
        if os.path.exists(path):
            books.append(Book(key, path))
    return books


def class_name_variants(name):
    """Split TSV class tokens like 'sorcerer/wizard' into canonical names."""
    out = []
    for part in name.split('/'):
        part = part.strip()
        if part:
            out.append(part.title())
    return out


def split_restriction(level_text):
    """'cleric 1, warpriest 1 (Abadar)' -> ('cleric 1, warpriest 1', 'Abadar'): AoN marks a spell only a god's worshipers, or
    one race or culture, may learn with a parenthesis at the end of its level line. Pure (tested)."""
    m = re.match(r'^(.*\d)\s*\(([^)]*)\)\s*$', level_text or '', re.S)
    return (m.group(1), m.group(2).strip()) if m else (level_text or '', '')


# Restrictions that name a race or a culture (AoN gives them like a god: 'bard 3 (Taldan)'); every other one names a god.
RESTRICTION_RACES = {'Catfolk', 'Chelaxian', 'Drow', 'Dwarf', 'Garundi', 'Gathlain', 'Ghoran', 'Goblin', 'Grippli', 'Half-Orc', 'Halfling',
                     'Keleshite', 'Kellid', 'Kobold', 'Nagaji', 'Shoanti', 'Taldan', 'Tengu', 'Tian', 'Tiefling', 'Ulfen', 'Varisian',
                     'Vine Leshy', 'werebear'}


def spell_restriction(level_text):
    """Who alone may learn a spell, from the end of its level line: {kind: 'god' | 'race', name, text}, or None. Pure (tested)."""
    name = split_restriction(level_text)[1]
    if not name:
        return None
    if name in RESTRICTION_RACES:
        return dict(kind='race', name=name, text=f'Only {name} characters can learn this spell')
    return dict(kind='god', name=name, text=f'Only worshipers of {name} can learn this spell')


def parse_level_text(text):
    """'Sorcerer: 3; Wizard: 3' or 'sorcerer/wizard 3, magus 3' -> {Class: level}. A trailing restriction, as in
    'cleric 1, warpriest 1 (Abadar)', is not part of the last class. Pure (tested)."""
    levels = {}
    if not text:
        return levels
    text, _ = split_restriction(text)
    for chunk in re.split(r'[;,]', text):
        m = re.match(r'\s*(.+?)[:\s]+(\d)\s*$', chunk)
        if not m:
            continue
        for c in class_name_variants(m.group(1)):
            levels[c] = int(m.group(2))
    return levels


def build_entries(books):
    entries = []
    seen = set()

    def add(cat, sub, name, source, summary, body_html, meta, text):
        key = (cat, norm(name))
        if key in seen:
            return False
        seen.add(key)
        entries.append(dict(cat=cat, sub=sub or '', name=name, source=source, summary=summary or '',
                            html=body_html, meta=json.dumps(meta), text=text))
        return True

    for b in books:
        for sid, s in b.sections.items():
            t = s['type']
            if not s['name']:
                continue
            cat = TYPE_CATEGORY.get(t)
            if t == 'section' and s['subtype'] == 'condition':
                cat = 'Condition'
            elif t == 'section':
                if b.key not in RULE_BOOKS or not s['body'] and not b.children.get(sid):
                    continue
                if any(a['type'] in SKIP_ANCESTORS for a in b.ancestors(sid)):
                    continue
                if s['rgt'] - s['lft'] > 120:  # whole chapters are too large to be useful entries
                    continue
                if re.fullmatch(r'\d+(st|nd|rd|th)[- ]Level|Level \d+', s['name']):  # table-of-contents style headings
                    continue
                cat = 'Rules'
            if not cat:
                continue
            if cat == 'Class Feature' and b.key in MONSTER_BOOKS:
                cat = 'Monster Ability'
            meta = {}
            sub = s['subtype']
            if t == 'spell':
                d = b.spell_details.get(sid, {})
                levels = {c: l for c, l in b.spell_lists.get(sid, [])} or parse_level_text(d.get('level_text'))
                meta = dict(school=d.get('school'), subschool=d.get('subschool_text'),
                            descriptor=d.get('descriptor_text'), levels=levels,
                            casting_time=d.get('casting_time'), components=d.get('component_text'),
                            range=d.get('range'), duration=d.get('duration'),
                            save=d.get('saving_throw'), sr=d.get('spell_resistance'))
                sub = d.get('school')
            elif t == 'feat':
                meta = dict(types=b.feat_types.get(sid, []))
                prereq = next((b.sections[c] for c in b.children.get(sid, []) if (b.sections[c]['name'] or '') == 'Prerequisites'), None)
                if prereq:
                    meta['prereq'] = clean(prereq['body'] or prereq['description'])
                sub = ', '.join(meta['types']) or 'General'
            elif t == 'race' and sub:
                sub = sub.replace('_', ' ').title()
            elif t == 'class' and sid in b.class_details:
                meta = dict(hit_die=b.class_details[sid]['hit_die'])
            elif t == 'class_archetype':
                kids = []
                for c in b.children.get(sid, []):
                    k = b.sections[c]
                    feature_html = (k['body'] or '') + ''.join(b.render(g, 2) for g in b.children.get(c, []))
                    kids.append((k['type'], k['name'], k['body'], feature_html))
                meta = archetypes.parse_archetype(s['name'], (sub or '').title(), s['body'], kids)
                sub = meta['cls'].lower()
            if sub:
                sub = sub.replace('_', ' ')
                if t in ('trait', 'racial_trait', 'ability'):
                    sub = sub.title()
            add(cat, sub, s['name'], s['source'] or b.key, s['description'], b.render(sid), meta,
                b.subtree_text(sid))
    return entries


def merge_aon_archetypes(entries):
    """Archetypes the PSRD books lack, parsed from Archives of Nethys by tools/aon_archetypes.py."""
    path = os.path.join(ROOT, 'data', 'aon_archetypes.json')
    if not os.path.exists(path):
        return 0
    have = {(json.loads(e['meta'])['cls'], norm(e['name'])) for e in entries if e['cat'] == 'Archetype'}
    added = 0
    for a in json.load(open(path, encoding='utf-8')):
        if (a['cls'], norm(a['name'])) in have:
            continue
        meta = a['meta']
        body = '<p>%s</p>' % html.escape(meta['description']) + ''.join(
            '<h4>%s</h4>%s' % (html.escape(f['name'] or ''), f['html']) for f in meta['features'])
        text = ' '.join([meta['description']] + [(f['name'] or '') + ' ' + re.sub(r'<[^>]+>', ' ', f['html'])
                                                for f in meta['features']])
        entries.append(dict(cat='Archetype', sub=a['cls'].lower(), name=a['name'], source=a['source'],
                            summary='', html=body, meta=json.dumps(meta), text=text, late=True))
        added += 1
    return added


def merge_aon_race_traits(entries):
    """The standard racial traits of the non-core races, from tools/aon_races.py (the books only give most of them their alternates)."""
    path = os.path.join(ROOT, 'data', 'aon_race_traits.json')
    if not os.path.exists(path):
        return 0
    have = {(e['sub'], norm(e['name'])) for e in entries if e['cat'] == 'Racial Trait'}
    added = 0
    for t in json.load(open(path, encoding='utf-8')):
        if (t['race'], norm(t['name'])) in have:
            continue
        entries.append(dict(cat='Racial Trait', sub=t['race'], name=t['name'], source=t['source'], summary='', html='<p>%s</p>' % t['text'],
                            meta='{}', text=t['name'] + ' ' + re.sub(r'<[^>]+>', ' ', t['text']), late=True))
        have.add((t['race'], norm(t['name'])))
        added += 1
    return added


def merge_extra_entries(entries):
    """Hand-typed entries (tools/extra_entries.py), skipping any the books already have."""
    have = {(e['cat'], e['sub'], norm(e['name'])) for e in entries}
    added = 0
    for cat, sub, name, source, text in extra_entries.ENTRIES:
        if (cat, sub, norm(name)) in have:
            continue
        entries.append(dict(cat=cat, sub=sub, name=name, source=source, summary='', html='<p>%s</p>' % html.escape(text),
                            meta='{}', text=name + ' ' + text, late=True))
        added += 1
    for cat, sub, name, source, body, meta in extra_classes.ENTRIES:  # hand-typed classes (tools/extra_classes.py)
        if (cat, sub, norm(name)) in have:
            continue
        entries.append(dict(cat=cat, sub=sub, name=name, source=source, summary='', html=body, meta=json.dumps(meta),
                            text=name + ' ' + re.sub(r'<[^>]+>', ' ', body), late=True))
        added += 1
    return added


def split_drawbacks(html_text):
    """The Ultimate Campaign "Drawbacks" rules entry as [(name, body_html)], one per <h4> heading. Pure (tested)."""
    parts = re.split(r'<h4>(.*?)</h4>', html_text or '')
    return [(clean(re.sub(r'<[^>]+>', '', name)), body.strip()) for name, body in zip(parts[1::2], parts[2::2]) if body.strip()]


def tag_drawbacks(entries):
    """Drawbacks are traits in reverse. The books file them as Trait entries with no category; the ones the Ultimate Campaign
    "Drawbacks" rules entry lists get sub 'Drawback' (any it lists that are missing are added), so pickers can tell them apart."""
    src = next((e for e in entries if e['cat'] == 'Rules' and e['name'] == 'Drawbacks' and e['source'] == 'Ultimate Campaign'), None)
    if not src:
        return 0
    listed = split_drawbacks(src['html'])
    names = {norm(n) for n, _ in listed}
    tagged = 0
    for e in entries:
        if e['cat'] == 'Trait' and not e['sub'] and norm(e['name']) in names:
            e['sub'] = 'Drawback'
            names.discard(norm(e['name']))
            tagged += 1
    for name, body in listed:  # listed but not filed as a trait
        if norm(name) in names:
            entries.append(dict(cat='Trait', sub='Drawback', name=name, source=src['source'], summary='', html=body, meta='{}',
                                text=name + ' drawback ' + re.sub(r'<[^>]+>', ' ', body), late=True))
            tagged += 1
    return tagged + add_extra_drawbacks(entries)


def add_extra_drawbacks(entries, extra=None):
    """The Player Companion drawbacks typed in tools/extra_drawbacks.py, as Trait entries with sub 'Drawback'; names already there are skipped."""
    have = {norm(e['name']) for e in entries if e['cat'] == 'Trait'}
    added = 0
    for name, source, text in (extra_drawbacks.DRAWBACKS if extra is None else extra):
        if norm(name) in have:
            continue
        entries.append(dict(cat='Trait', sub='Drawback', name=name, source=source, summary='', html='<p>%s</p>' % html.escape(text),
                            meta='{}', text=name + ' drawback ' + text, late=True))
        have.add(norm(name))
        added += 1
    return added


def tag_racial_traits(entries):
    """One name per race, and for each alternate racial trait what it replaces (meta.replaces, and "Replaces X." as its summary)."""
    tagged = 0
    for e in entries:
        if e['cat'] != 'Racial Trait':
            continue
        e['sub'] = racetraits.RACE_NAMES.get(e['sub'], e['sub'])
        reps = racetraits.replaced_traits(e['html'])
        alts = [] if reps else racetraits.altered_traits(e['html'])
        if alts:  # an alternate trait that changes a standard one without replacing it
            meta = json.loads(e['meta'] or '{}')
            meta['alters'] = alts
            e['meta'] = json.dumps(meta)
            if not e['summary']:
                e['summary'] = 'Alters ' + ', '.join(alts) + '.'
            tagged += 1
        if reps:
            meta = json.loads(e['meta'] or '{}')
            meta['replaces'] = reps
            e['meta'] = json.dumps(meta)
            if not e['summary']:
                e['summary'] = 'Replaces ' + ', '.join(reps) + '.'
            tagged += 1
    return tagged


def merge_tsv_spells(entries):
    path = os.path.join(SRC, 'spells.tsv')
    if not os.path.exists(path):
        return 0
    csv.field_size_limit(10 ** 9)
    by_name = {norm(e['name']): e for e in entries if e['cat'] == 'Spell'}
    added = 0
    with open(path, encoding='utf-8') as f:
        for r in csv.DictReader(f, delimiter='\t'):
            levels = parse_level_text(r.get('spell_level'))
            existing = by_name.get(norm(r['name']))
            if existing:
                meta = json.loads(existing['meta'])
                for c, l in levels.items():
                    meta.setdefault('levels', {}).setdefault(c, l)
                existing['meta'] = json.dumps(meta)
                continue
            entries.append(spell_entry(r))
            by_name[norm(r['name'])] = entries[-1]
            added += 1
    return added


def spell_entry(r):
    """A Spell entry from a row with the spreadsheet's column names (spells.tsv or data/aon_spells.json). Pure (tested)."""
    school = r['school'] + (f' ({r["subschool"]})' if r['subschool'] else '') + \
        (f' [{r["descriptor"]}]' if r['descriptor'] else '')
    rows = [('School', school), ('Level', r['spell_level']), ('Casting Time', r['casting_time']),
            ('Components', r['components']), ('Range', r['range']), ('Area', r['area']),
            ('Effect', r['effect']), ('Target', r['targets']), ('Duration', r['duration']),
            ('Saving Throw', r['saving_throw']), ('Spell Resistance', r['spell_resistence'])]
    stat = '<dl class="stat">' + ''.join(f'<dt>{k}</dt><dd>{html.escape(v)}</dd>' for k, v in rows if v) + '</dl>'
    body = r.get('description_formated') or f'<p>{html.escape(r.get("description", ""))}</p>'
    meta = dict(school=r['school'], subschool=r['subschool'], descriptor=r['descriptor'], levels=parse_level_text(r['spell_level']),
                casting_time=r['casting_time'], components=r['components'], range=r['range'],
                duration=r['duration'], save=r['saving_throw'], sr=r['spell_resistence'])
    restricted = spell_restriction(r['spell_level'])
    if restricted:
        meta['restricted'] = restricted
        banner = (f'<p class="spell-restricted"><b>⚠ Restricted spell.</b> {html.escape(restricted["text"])}, '
                  'even from a class list it is on.</p>')
        stat = banner + stat
    return dict(cat='Spell', sub=r['school'], name=r['name'], source=r['source'],
                summary=(r.get('short_description') or '').strip(), html=stat + body,
                meta=json.dumps(meta), text=clean(body))


def merge_aon_spells(entries, rows=None):
    """Spells the books and the spreadsheet lack, from tools/aon_spells.py (data/aon_spells.json). They take the ids after every
    other entry, in the file's order (new ones are appended), so no saved id moves; names already there are skipped."""
    if rows is None:
        path = os.path.join(ROOT, 'data', 'aon_spells.json')
        rows = json.load(open(path, encoding='utf-8')) if os.path.exists(path) else []
    have = {norm(e['name']) for e in entries if e['cat'] == 'Spell'}
    added = 0
    for i, r in enumerate(rows):
        if norm(r['name']) in have:
            continue
        entries.append(dict(spell_entry(r), late=2, order=i))
        have.add(norm(r['name']))
        added += 1
    return added


# ---------------- class tables ----------------

def find_class(books, name, book_key):
    for b in books:
        if b.key != book_key:
            continue
        for sid, s in b.sections.items():
            if s['type'] == 'class' and s['name'] == name:
                return b, sid
    raise KeyError(name)


def descendants(b, sid):
    for c in b.children.get(sid, []):
        yield b.sections[c]
        yield from descendants(b, c)


def spell_cols(headers):
    cols = {}
    for i, h in enumerate(headers):
        last = h.split('/')[-1].strip()
        m = re.match(r'^(\d)(st|nd|rd|th)?$', last)
        if m and ('Spell' in h or 'Extract' in h or re.match(r'^\d', h)):
            cols[int(m.group(1))] = i
    return cols


def cell_num(v):
    v = (v or '').strip()
    if not v or not re.search(r'\d', v):
        return None
    return parse_int(v)


def parse_class_skills(text):
    text = clean(text)
    found = []
    for sk in SKILLS:
        if sk == 'Knowledge':
            for m in re.finditer(r'Knowledge \(([^)]*)\)', text):
                inner = m.group(1).lower()
                if inner.startswith('all'):
                    found += [f'Knowledge ({k})' for k in KNOWLEDGES]
                else:
                    for k in KNOWLEDGES:
                        if k in inner:
                            found.append(f'Knowledge ({k})')
        elif re.search(r'\b' + re.escape(sk) + r'\b', text):
            found.append(sk)
    return sorted(set(found))


def build_classes(books):
    out = []
    for name, book_key, group, casting in CLASSES:
        b, sid = find_class(books, name, book_key)
        desc = list(descendants(b, sid))
        main = known = prepared = None
        for s in desc:
            if s['type'] != 'table' or not s['body']:
                continue
            t = parse_table(s['body'])
            heads = ' '.join(t['headers'])
            if (heads.startswith('Level Base Attack Bonus') or heads.startswith('Level Bonus Save'))                     and len(t['rows']) >= 20 and main is None:
                main = t
            elif 'Known' in (s['name'] or '') + t['caption'] and len(t['rows']) >= 20 and known is None:
                known = t
            elif 'Prepared' in (s['name'] or '') + t['caption'] and len(t['rows']) >= 20:
                prepared = t
        if main is None:
            print('!! no table for', name, file=sys.stderr)
            continue
        h = main['headers']
        idx = {'Base Attack': 1, 'Fort': 2, 'Ref': 3, 'Will': 4}  # every progression table uses this column order
        special_i = next((i for i, x in enumerate(h) if x.startswith('Special')), None)
        scols = spell_cols(h) if casting else {}
        kcols = spell_cols(known['headers']) if known else {}
        pcols = spell_cols(prepared['headers']) if prepared else {}
        levels = []
        for li, row in enumerate(main['rows'][:20]):
            bab = parse_int(row[idx['Base Attack']])
            lv = dict(level=li + 1, bab=bab, fort=parse_int(row[idx['Fort']]),
                      ref=parse_int(row[idx['Ref']]), will=parse_int(row[idx['Will']]),
                      special=clean(row[special_i]) if special_i is not None else '')
            if casting:
                spd = [None] * 10
                for sl, ci in scols.items():
                    spd[sl] = cell_num(row[ci]) if ci < len(row) else None
                    # paladin-style '0' means bonus spells only
                lv['spells_per_day'] = spd
                if known:
                    kr = known['rows'][li]
                    lv['spells_known'] = [cell_num(kr[kcols[sl]]) if sl in kcols and kcols[sl] < len(kr) else None for sl in range(10)]
                if prepared:
                    pr = prepared['rows'][li]
                    lv['spells_prepared'] = [cell_num(pr[pcols[sl]]) if sl in pcols and pcols[sl] < len(pr) else None for sl in range(10)]
            levels.append(lv)
        skills_sec = next((s for s in desc if (s['name'] or '') == 'Class Skills'), None)
        ranks_sec = next((s for s in desc if (s['name'] or '').startswith('Skill Ranks')), None)
        ranks = parse_int(clean(ranks_sec['body'])) if ranks_sec else None
        skill_text = skills_sec['body'] if skills_sec else ''
        if not clean(skill_text):  # some books put class skills in the class body paragraph
            m = re.search(r'Class Skills(.*?)(Skill Ranks|$)', b.subtree_text(sid), re.S)
            skill_text = m.group(1) if m else ''
            if ranks is None:
                m2 = re.search(r'Skill Ranks per Level:?\s*(\d+)', b.subtree_text(sid))
                ranks = int(m2.group(1)) if m2 else None
        cd = dict(b.class_details.get(sid, {}))
        if not cd.get('hit_die'):
            hd_sec = next((s for s in desc if (s['name'] or '') == 'Hit Die'), None)
            cd['hit_die'] = clean(hd_sec['body']) if hd_sec else None
        max_sl = max([i for i in range(10) if any((lv.get('spells_per_day') or [None] * 10)[i] is not None for lv in levels)] or [0]) if casting else 0
        entry = dict(name=name, group=group, source=b.sections[sid]['source'], hit_die=parse_int(cd.get('hit_die')),
                     alignment=clean(cd.get('alignment')), skill_ranks=ranks,
                     class_skills=parse_class_skills(skill_text), levels=levels)
        if casting:
            entry['casting'] = dict(casting, max_level=max_sl, tradition=TRADITION.get(name, 'arcane'))
        out.append(entry)
    return out + build_prestige(books) + extra_classes.CLASSES  # the last: hand-typed third-party prestige classes


# Which prestige classes can advance a base class's spellcasting: "+1 level of existing arcane spellcasting class" asks for an arcane one.
# Alchemist and investigator extracts are not arcane or divine spells; they count only where the table says "existing class" or names the alchemist.
TRADITION = {
    **{n: 'arcane' for n in ('Bard', 'Sorcerer', 'Wizard', 'Witch', 'Magus', 'Summoner', 'Arcanist', 'Bloodrager', 'Skald')},
    **{n: 'divine' for n in ('Cleric', 'Druid', 'Paladin', 'Ranger', 'Inquisitor', 'Oracle', 'Antipaladin', 'Hunter', 'Shaman', 'Warpriest')},
    'Alchemist': 'alchemy', 'Investigator': 'alchemy',
}

PRESTIGE = [
    ('Arcane Archer', 'cr'), ('Arcane Trickster', 'cr'), ('Assassin', 'cr'), ('Dragon Disciple', 'cr'), ('Duelist', 'cr'),
    ('Eldritch Knight', 'cr'), ('Loremaster', 'cr'), ('Mystic Theurge', 'cr'), ('Pathfinder Chronicler', 'cr'), ('Shadowdancer', 'cr'),
    ('Battle Herald', 'apg'), ('Holy Vindicator', 'apg'), ('Horizon Walker', 'apg'), ('Master Chymist', 'apg'), ('Master Spy', 'apg'),
    ('Nature Warden', 'apg'), ('Rage Prophet', 'apg'), ('Stalwart Defender', 'apg'),
]


# Their tables say "+1 level of existing class", but the class text says an arcane spellcasting class.
ARCANE_ONLY = {'Arcane Archer': 'arcane', 'Arcane Trickster': 'arcane'}


def advances_of(cell):
    """'+1 level of existing arcane spellcasting class/+1 level of existing divine spellcasting class' -> ['arcane', 'divine'].
    Each entry is 'arcane', 'divine', 'any' (any spellcasting class) or a class name ('Alchemist'); [] for a level that advances nothing."""
    out = []
    for part in clean(cell).split('/'):
        p = part.lower()
        if 'level of' not in p:
            continue
        out.append('arcane' if 'arcane' in p else 'divine' if 'divine' in p else 'Alchemist' if 'alchemist' in p else 'any')
    return out


def build_prestige(books):
    """The Core Rulebook and APG prestige classes: 10 levels each, the requirements as text, and which spellcasting each level advances."""
    out = []
    for name, book_key in PRESTIGE:
        b, sid = find_class(books, name, book_key)
        desc = list(descendants(b, sid))
        main = None
        for s in desc:
            if s['type'] == 'table' and s['body']:
                t = parse_table(s['body'])
                if ' '.join(t['headers']).startswith('Level Base Attack Bonus') and len(t['rows']) >= 10:
                    main = t
                    break
        if main is None:
            print('!! no table for', name, file=sys.stderr)
            continue
        h = main['headers']
        special_i = next((i for i, x in enumerate(h) if x.startswith('Special')), None)
        spell_i = next((i for i, x in enumerate(h) if 'per Day' in x), None)
        levels = []
        for li, row in enumerate(main['rows'][:10]):
            lv = dict(level=li + 1, bab=parse_int(row[1]), fort=parse_int(row[2]), ref=parse_int(row[3]), will=parse_int(row[4]),
                      special=clean(row[special_i]).strip('�—- ') if special_i is not None else '')
            adv = advances_of(row[spell_i]) if spell_i is not None and spell_i < len(row) else []
            adv = [ARCANE_ONLY.get(name, a) if a == 'any' else a for a in adv]
            if adv:
                lv['advances'] = adv
            levels.append(lv)
        by_name = {s['name']: s for s in desc}
        req = by_name.get('Requirements')
        req_parts = []
        if req:  # its own text is only "To qualify ... the following criteria"
            for c in b.children.get(req['section_id'], []):
                cs = b.sections[c]
                text = clean(cs['description'] or '') or clean(cs['body'])
                if cs['name'] and text:
                    req_parts.append(f"{cs['name']}: {text}")
        ranks_sec = next((s for s in desc if (s['name'] or '').startswith('Skill Ranks')), None)
        skills_sec = by_name.get('Class Skills')
        cd = b.class_details.get(sid, {})
        out.append(dict(name=name, group='Prestige', prestige=True, source=b.sections[sid]['source'], hit_die=parse_int(cd.get('hit_die')),
                        alignment=clean(cd.get('alignment')), skill_ranks=parse_int(clean(ranks_sec['body'] or ranks_sec['description'])) if ranks_sec else None,
                        class_skills=parse_class_skills(skills_sec['body'] or skills_sec['description'] or '') if skills_sec else [],
                        requirements=req_parts, levels=levels))
    return out


def write_db(entries):
    os.makedirs(os.path.dirname(OUT_DB), exist_ok=True)
    out = OUT_DB
    try:
        if os.path.exists(out):
            os.remove(out)
    except PermissionError:
        # The app has the database open. Write alongside it; app.py swaps it in on next start.
        out = OUT_DB + '.new'
        if os.path.exists(out):
            os.remove(out)
        print(f'NOTE: {OUT_DB} is in use (app running?), wrote {out}; it will be installed when the app restarts.')
    db = sqlite3.connect(out)
    db.executescript('''
        create table entries (id integer primary key, cat text, sub text, name text, source text,
                              summary text, html text, meta text);
        create index entries_cat on entries(cat, name);
        -- content='' (contentless): the index only, no second copy of the text. app.py always joins entries by rowid and never asks
        -- the index for column values, snippets or highlights, so nothing is lost and the file is about a third smaller.
        create virtual table entries_fts using fts5(name, summary, text, content='', tokenize='porter unicode61');
    ''')
    # Characters save entry ids, so entries added later (`late`) get the ids after all the others: adding one
    # must not move the id of anything that was already there.
    # Archives of Nethys spells (late=2) come after even those, in the order of their file, so a new one is always the last id.
    entries.sort(key=lambda e: (int(e.get('late') or 0), e.get('order', 0), e['cat'], e['name'].lower()))
    for i, e in enumerate(entries, 1):
        db.execute('insert into entries values (?,?,?,?,?,?,?,?)',
                   (i, e['cat'], e['sub'], e['name'], e['source'], e['summary'], e['html'], e['meta']))
        db.execute('insert into entries_fts(rowid, name, summary, text) values (?,?,?,?)',
                   (i, e['name'], e['summary'], e['text']))
    db.commit()
    db.execute('vacuum')
    db.close()


def write_ogl(books):
    """The Open Game License text and Section 15 notices, shown from the app's sidebar."""
    ogl = next((b for b in books if b.key == 'ogl'), None)
    if not ogl:
        return
    root = next(sid for sid, s in ogl.sections.items() if s['parent_id'] is None)
    body = ogl.render(root, depth=1)
    extra = ('<h4>Cookie\'s Sheets</h4><p>This application is not published, endorsed, or specifically approved by Paizo Inc. '
             'Game content is Open Game Content used under the Open Game License v1.0a. Data compiled from the PSRD-Data project '
             '(github.com/devonjones/PSRD-Data) and the community Pathfinder spell spreadsheet. '
             'Quick-rules summaries and application code are original to this application.</p>')
    with open(os.path.join(ROOT, 'web', 'ogl.html'), 'w', encoding='utf-8') as f:
        f.write(extra + body)


def main():
    books = load_books()
    write_ogl(books)
    print('loaded', len(books), 'books')
    entries = build_entries(books)
    added = merge_tsv_spells(entries)
    print('added', added, 'spells from spreadsheet')
    # After everything else, so the ids of the entries above (saved on characters) do not move.
    print('added', merge_aon_archetypes(entries), 'archetypes from Archives of Nethys')
    print('added', merge_aon_race_traits(entries), 'standard racial traits from Archives of Nethys')
    print('added', merge_extra_entries(entries), 'hand-typed entries')
    print('added', merge_aon_spells(entries), 'spells from Archives of Nethys')
    print('drawbacks tagged:', tag_drawbacks(entries))
    print('alternate racial traits tagged:', tag_racial_traits(entries))
    gear_list = equipment.build(books)
    stats = equipment.enrich(entries, gear_list, equipment.weapon_groups(books))
    print('combat stats added to', stats, 'weapon and armor entries')
    from collections import Counter
    print(Counter(e['cat'] for e in entries))
    write_db(entries)
    classes = build_classes(books)
    with open(OUT_CLASSES, 'w', encoding='utf-8') as f:
        json.dump(classes, f, indent=1)
    print('wrote', len(classes), 'classes')
    comp = companions.build(books)
    with open(OUT_COMPANIONS, 'w', encoding='utf-8') as f:
        json.dump(comp, f, indent=1)
    fcb_data = fcb.build(books)
    for race, options in extra_entries.FCB.items():  # hand-typed ones (tools/extra_entries.py)
        fcb_data.setdefault(race, {}).update(options)
    with open(OUT_FCB, 'w', encoding='utf-8') as f:
        json.dump(fcb_data, f, indent=1)
    print('wrote racial favored class options:', len(fcb_data), 'races,', sum(len(o) for r in fcb_data.values() for o in r.values()), 'options')
    grant_data = grants.build(books, {e['name'].lower(): e['name'] for e in entries if e['cat'] == 'Spell'})
    with open(OUT_GRANTS, 'w', encoding='utf-8') as f:
        json.dump(grant_data, f, indent=1, ensure_ascii=False)
    print('wrote granted spell lists:', {k: len(v) for k, v in grant_data.items()})
    summon_data, summon_misses = summons.build(books)
    with open(OUT_SUMMONS, 'w', encoding='utf-8') as f:
        json.dump(summon_data, f, indent=1)
    print('wrote summons:', {k: len(v) for k, v in summon_data['families'].items()}, len(summon_data['creatures']), 'stat blocks', summon_misses or '')
    creature_list = creatures.build(books)
    with open(OUT_CREATURES, 'w', encoding='utf-8') as f:
        json.dump(creature_list, f, separators=(',', ':'), ensure_ascii=False)
    print('wrote creatures:', len(creature_list), 'stat blocks')
    with open(OUT_EQUIPMENT, 'w', encoding='utf-8') as f:
        json.dump(gear_list, f, separators=(',', ':'), ensure_ascii=False)
    print('wrote equipment:', len(gear_list['weapons']), 'weapons,', len(gear_list['armor']), 'armor and shields')
    print('wrote companions:', len(comp['animal']['species']), 'animals,', len(comp['familiar']['species']), 'familiars,', len(comp['eidolon']['evolutions']), 'evolutions')


if __name__ == '__main__':
    main()
