"""Spells from Archives of Nethys, for the ones neither the PSRD books nor the spell spreadsheet have.

The list of every spell (Spells.aspx?Class=All) is compared with the compendium (data/pf1e.db); each missing spell's page is fetched
once, politely (one request every 3 seconds, see aon_archetypes.fetch), into `tools/sources/aon/spells/` (git-ignored). The parsed
result is `data/aon_spells.json` (committed), so a normal build needs no network.

    python tools/aon_spells.py                 # fetch and parse every missing spell (cached pages are not fetched again)
    python tools/aon_spells.py "Life Shield"   # just these

The JSON keeps its order and new spells are appended: `build_data.py` gives these spells the last entry ids in this order,
so a saved character's spell ids never move. Rows use the spell spreadsheet's column names (see build_data.spell_entry).
"""
import html
import json
import os
import re
import sqlite3
import sys
import urllib.parse

from aon_archetypes import BASE, CACHE, fetch

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..')
OUT = os.path.join(ROOT, 'data', 'aon_spells.json')
SPELL_CACHE = os.path.join(CACHE, 'spells')
# Added by hand first (as tools/extra_spells.py), so they keep the first ids.
FIRST = ['Life Shield', 'Empower Holy Water', 'Sphere of Warding']
ROMAN = {'1': 'i', '2': 'ii', '3': 'iii', '4': 'iv', '5': 'v', '6': 'vi', '7': 'vii', '8': 'viii', '9': 'ix'}
KEEP_TAGS = {'i', 'b', 'em', 'strong', 'p', 'br', 'table', 'thead', 'tbody', 'tr', 'td', 'th', 'ul', 'ol', 'li', 'caption'}


def norm(s):
    """A spell name for matching: "Summon Monster 3" and "Summon Monster III" are the same spell. Pure (tested)."""
    s = re.sub(r'\s(\d)$', lambda m: ' ' + ROMAN[m.group(1)], s.strip().lower())
    return re.sub(r'[^a-z0-9]', '', s)


def all_spells():
    """{name: one-line summary} for every spell on AoN's list, in its order."""
    page = fetch(f'{BASE}Spells.aspx?Class=All', os.path.join(CACHE, 'list_spells_all.html'))
    return list_summaries(page)


def list_summaries(page):
    """{name: summary} from the Spells.aspx list: `<a href="SpellDisplay.aspx?ItemName=X">...</a></b>: summary<br />`. Pure (tested)."""
    out = {}
    for m in re.finditer(r'SpellDisplay\.aspx\?ItemName=([^"]+)"[^>]*>.*?</a></b>:?(.*?)<br', page, re.S):
        out.setdefault(html.unescape(m.group(1)).strip(), plain(m.group(2)))
    return out


def have_names():
    """Spell names the compendium has from the books and the spreadsheet (the last build)."""
    db = os.path.join(ROOT, 'data', 'pf1e.db')
    con = sqlite3.connect(db)
    try:
        return {norm(r[0]) for r in con.execute("select name from entries where cat='Spell'")}
    finally:
        con.close()


def tidy(frag):
    """AoN markup made plain: links become their text, only simple formatting tags stay, a lost character (U+FFFD,
    nearly always a curly apostrophe on these pages) becomes one."""
    frag = re.sub(r'<a\b[^>]*>(.*?)</a>', r'\1', frag, flags=re.S)
    frag = re.sub(r'<(/?)(\w+)[^>]*?(/?)>', lambda m: f'<{m.group(1)}{m.group(2).lower()}{m.group(3)}>'
                  if m.group(2).lower() in KEEP_TAGS else '', frag)
    return frag.replace('�', '’').strip()


def plain(frag):
    return re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', '', tidy(frag)))).strip()


def parse_spell(name, page):
    """A spreadsheet-shaped row from a SpellDisplay page, or None. Pure (tested).

    A page can hold more than one spell: one that "functions like arcane eye" shows arcane eye first, and a greater version
    may follow its base spell. Each starts at its own title; the one whose title is the spell's name is read."""
    blocks = ''.join(re.findall(r'id="MainContent_DataListTypes_LabelName_\d+">(.*?)</span>\s*</td>', page, re.S))
    body = None
    for chunk in re.split(r'(?=<h1 class="title">)', blocks):
        t = re.match(r'<h1 class="title">(.*?)</h1>', chunk, re.S)
        if t and norm(plain(t.group(1))) == norm(name):
            body = chunk
            break
    if body is None:
        return None
    parts = re.split(r'<h3 class="framing">\s*Description\s*</h3>', body, maxsplit=1)
    if len(parts) < 2:
        return None
    head, desc = parts
    desc = re.split(r'<h[12]\b', desc)[0]  # a mythic version or a second entry starts a new heading

    def field(label):
        f = re.search(r'<b>' + label + r'</b>(.*?)(?=<b>|<br\s*/?>|<h3|$)', head, re.S)
        return plain(f.group(1)).strip(' ;') if f else ''

    src = re.search(r'<b>Source</b>.*?<i>(.*?)</i>', head, re.S)
    source = re.sub(r'\s+pg\.?\s*\S*$', '', plain(src.group(1))) if src else 'Archives of Nethys'
    school_text = field('School')  # "conjuration (healing) [good]"
    sm = re.match(r'([a-z]+)\s*(?:\(([^)]*)\))?\s*(?:\[([^\]]*)\])?', school_text)
    paras = [tidy(p) for p in re.split(r'(?:<br\s*/?>\s*){2,}', desc) if plain(p)]
    desc_html = ''.join(p if p.startswith('<table') else f'<p>{p}</p>' for p in paras)
    title = re.search(r'<h1 class="title">(.*?)</h1>', body, re.S)
    return dict(
        name=plain(title.group(1)) if title else name, school=sm.group(1) if sm else school_text,
        subschool=(sm.group(2) or '') if sm else '', descriptor=(sm.group(3) or '') if sm else '',
        spell_level=field('Level'), casting_time=field('Casting Time'), components=field('Components'),
        range=field('Range'), area=field('Area'), effect=field('Effect'), targets=field('Targets?'),
        duration=field('Duration'), saving_throw=field('Saving Throw'), spell_resistence=field('Spell Resistance'),
        source=source, short_description='', description=plain(desc), description_formated=desc_html)


def main(only):
    result = json.load(open(OUT, encoding='utf-8')) if os.path.exists(OUT) else []
    summaries = all_spells()
    for r in result:  # older rows get the list's summary too
        r['short_description'] = r.get('short_description') or summaries.get(r['name'], '')
    done = {norm(r['name']) for r in result}
    if only:
        todo = only
    else:
        have = have_names() - {norm(n) for n in FIRST}
        todo = FIRST + [n for n in summaries if norm(n) not in have and n not in FIRST]
    todo = [n for n in todo if norm(n) not in done]
    print(len(todo), 'spells to read', flush=True)
    for i, name in enumerate(todo, 1):
        safe = re.sub(r'[^A-Za-z0-9]+', '_', name).strip('_')
        page = fetch(f'{BASE}SpellDisplay.aspx?ItemName={urllib.parse.quote(name)}', os.path.join(SPELL_CACHE, safe + '.html'))
        row = parse_spell(name, page)
        if row:
            row['short_description'] = summaries.get(name, '')
        if not row:
            print('!! could not read', name, flush=True)
            continue
        result.append(row)
        done.add(norm(name))
        if i % 25 == 0:
            print(i, '/', len(todo), name, flush=True)
            save(result)
    save(result)
    print('wrote', len(result), 'spells to', OUT)


def save(result):
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump(result, f, ensure_ascii=False, indent=1)


if __name__ == '__main__':
    main(sys.argv[1:])
