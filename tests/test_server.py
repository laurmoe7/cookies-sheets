"""Server tests: character storage, compendium search/lookup, and the HTTP API.

Run with:  python -m unittest discover -s tests -p "test_*.py"
Characters are written to a temporary folder, never to Documents\\Pathfinder Characters.
No network access is needed.
"""
import concurrent.futures
import json
import os
import shutil
import socket
import sys
import tempfile
import time
import unittest
from unittest import mock
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TMP = tempfile.mkdtemp(prefix='pf-test-chars-')
os.environ['PF_CHAR_DIR'] = TMP  # must be set before app is imported
sys.path.insert(0, ROOT)
import app  # noqa: E402



def tearDownModule():
    app.close_db()  # the tests above call the compendium functions on this thread
    shutil.rmtree(TMP, ignore_errors=True)


HAVE_DB = os.path.exists(os.path.join(ROOT, 'data', 'pf1e.db'))
NEEDS_DB = unittest.skipUnless(HAVE_DB, 'data/pf1e.db missing: run python tools/build_data.py')


class CharacterStorage(unittest.TestCase):
    def test_round_trip_and_list(self):
        r = app.save_character({'id': None, 'name': 'Valeros', 'race': 'Human',
                                'levelUps': [{'cls': 'Fighter'}, {'cls': 'Fighter'}, {'cls': 'Rogue'}]})
        self.assertRegex(r['id'], r'^[0-9a-f]{12}$')
        self.assertEqual(app.load_character(r['id'])['name'], 'Valeros')
        listed = {c['id']: c for c in app.list_characters()}
        self.assertEqual(listed[r['id']]['summary'], 'Fighter 2 / Rogue 1')
        self.assertIsNone(listed[r['id']]['retired'], 'still adventuring')

    def test_graveyard_marker_is_listed(self):
        """The Characters page puts a save with `retired` in the graveyard; an odd status reads as retired."""
        a = app.save_character({'name': 'Fallen', 'retired': {'status': 'dead', 'date': '2026-11-11', 'note': 'Eaten by a grue'}})
        b = app.save_character({'name': 'Odd', 'retired': {'status': 'zombie'}})
        try:
            listed = {c['id']: c for c in app.list_characters()}
            self.assertEqual(listed[a['id']]['retired'], {'status': 'dead', 'date': '2026-11-11', 'note': 'Eaten by a grue'})
            self.assertEqual(listed[b['id']]['retired']['status'], 'retired')
        finally:
            app.delete_character(a['id']); app.delete_character(b['id'])

    def test_a_hand_edited_file_does_not_break_the_list(self):
        """One file with a bad 'updated' used to make the sort throw, so the Characters page showed nothing at all."""
        with open(os.path.join(app.CHAR_DIR, 'handedit01.json'), 'w', encoding='utf-8') as f:
            json.dump({'id': 'handedit01', 'name': 'Odd', 'updated': None, 'levelUps': [None, {'cls': 'Bard'}]}, f)
        try:
            listed = {c['id']: c for c in app.list_characters()}
            self.assertEqual(listed['handedit01']['summary'], 'Bard 1')
            self.assertIsInstance(listed['handedit01']['updated'], float, 'the file time stands in')
        finally:
            os.remove(os.path.join(app.CHAR_DIR, 'handedit01.json'))

    def test_delete_moves_to_trash(self):
        r = app.save_character({'name': 'Doomed'})
        app.delete_character(r['id'])
        self.assertFalse(os.path.exists(os.path.join(TMP, r['id'] + '.json')))
        self.assertTrue(any(f.startswith(r['id']) for f in os.listdir(app.TRASH_DIR)))

    def test_restore_and_purge(self):
        r = app.save_character({'id': None, 'name': 'Kyra', 'race': 'Human', 'levelUps': [{'cls': 'Cleric'}]})
        app.delete_character(r['id'])
        gone = [d for d in app.list_deleted() if d['id'] == r['id']]
        self.assertEqual(len(gone), 1)
        self.assertEqual((gone[0]['name'], gone[0]['race'], gone[0]['summary']), ('Kyra', 'Human', 'Cleric 1'))
        self.assertAlmostEqual(gone[0]['deleted'], time.time(), delta=5)
        back = app.restore_character(gone[0]['file'])
        self.assertEqual(back['id'], r['id'], 'the id is free, so the character keeps it')
        self.assertEqual(app.load_character(r['id'])['name'], 'Kyra')
        self.assertFalse([d for d in app.list_deleted() if d['id'] == r['id']], 'restoring empties the bin of it')
        # Deleted, then another character saved under the same id (a re-import): restoring must not overwrite the newer one.
        app.delete_character(r['id'])
        app.save_character({'id': r['id'], 'name': 'Kyra the second', 'levelUps': []})
        f = next(d['file'] for d in app.list_deleted() if d['id'] == r['id'])
        back2 = app.restore_character(f)
        self.assertNotEqual(back2['id'], r['id'])
        self.assertEqual(app.load_character(r['id'])['name'], 'Kyra the second')
        self.assertEqual(app.load_character(back2['id'])['name'], 'Kyra')
        app.delete_character(back2['id'])
        f = next(d['file'] for d in app.list_deleted() if d['id'] == back2['id'])
        app.purge_character(f)
        self.assertFalse(os.path.exists(os.path.join(app.TRASH_DIR, f)))
        for bad in ('../x.json', 'abc.json', '', 'abc-12.txt', 'abc-12.json.bak'):
            with self.assertRaises(ValueError):
                app.restore_character(bad)
            with self.assertRaises(ValueError):
                app.purge_character(bad)

    def test_rejects_path_tricks(self):
        for bad in ['../evil', 'a/b', '', 'x.json']:
            with self.assertRaises(ValueError):
                app._char_path(bad)


@NEEDS_DB
class Compendium(unittest.TestCase):
    def test_exact_spell_name_ranks_first(self):
        top = app.search('fireball')[0]
        self.assertEqual((top['name'], top['cat']), ('Fireball', 'Spell'))

    def test_category_filter(self):
        self.assertTrue(all(r['cat'] == 'Feat' for r in app.search('power', cat='Feat')))

    def test_entry_by_name(self):
        e = app.get_entry(name='power attack', cat='Feat')
        self.assertEqual(e['name'], 'Power Attack')
        self.assertIn('Prerequisite', e['html'])

    def test_spell_list_by_class_and_level(self):
        lvl1 = app.spells(cls='Wizard', level='1')
        names = {s['name'] for s in lvl1}
        self.assertIn('Magic Missile', names)
        self.assertNotIn('Fireball', names)
        self.assertTrue(all(s['level'] == 1 for s in lvl1))
        self.assertGreater(len(lvl1), 100, 'level filter must apply before the result limit')

    def test_entry_counts(self):
        counts = {r['cat']: r['n'] for r in app.categories()}
        self.assertGreater(counts['Spell'], 2000)
        self.assertGreater(counts['Feat'], 1000)
        self.assertGreater(counts['Trait'], 200)

    def test_archetypes_by_class(self):
        rogue = {a['name']: a for a in app.archetypes('Rogue')}
        self.assertIn('Acrobat', rogue)
        acro = rogue['Acrobat']
        self.assertEqual(acro['cls'], 'Rogue')
        self.assertTrue(acro['description'])
        self.assertEqual([(f['name'], f['level']) for f in acro['features'] if not f['advice']],
                         [('Expert Acrobat', 1), ('Second Chance', 3)])
        self.assertTrue(any(a['diminished'] for a in app.archetypes('Magus')), 'kensai and myrmidarch')
        self.assertEqual(app.archetypes('Nonexistent'), [])

    def test_archetypes_from_aon(self):
        # Ninja, Samurai and Antipaladin archetypes come from Archives of Nethys (tools/aon_archetypes.py).
        counts = {c: len(app.archetypes(c)) for c in ('Ninja', 'Samurai', 'Antipaladin')}
        self.assertEqual(counts, {'Ninja': 5, 'Samurai': 7, 'Antipaladin': 9})
        frozen = {a['name']: a for a in app.archetypes('Ninja')}['Frozen Shadow']
        feats = {f['name']: f for f in frozen['features']}
        self.assertEqual(feats['Track Victim (Ex)']['level'], 4)
        self.assertEqual([r['name'] for r in feats['Track Victim (Ex)']['replaces']], ['uncanny dodge'])
        self.assertEqual(frozen['classSkills'], {'add': ['Survival'], 'remove': ['Diplomacy']})
        self.assertNotIn('�', ' '.join(f['html'] for f in frozen['features']))

    def test_character_list_summary_names_archetypes(self):
        c = dict(levelUps=[dict(cls='Arcanist')] * 8 + [dict(cls='Rogue')], archetypes={'Arcanist': [dict(name='White Mage')], 'Rogue': 'Scout, Thug'})
        self.assertEqual(app._summary(c), 'Arcanist (White Mage) 8 / Rogue (Scout, Thug) 1')
        self.assertEqual(app._summary(dict(levelUps=[dict(cls='Fighter')])), 'Fighter 1')

    def test_browse_starts_with_letters(self):
        names = [r['name'] for r in app.search('', '', 60)]
        self.assertTrue(names and all(n[:1].isalpha() for n in names), 'an empty search opens on names that start with a letter')
        self.assertEqual(names, sorted(names), 'and in name order')
        later = app.search('', 'Magic Item', 5000)
        self.assertIn('-2 Cursed Sword', [r['name'] for r in later], 'names starting with punctuation or digits come at the end')

    def test_search_filters_by_sub_category(self):
        meta = app.search('', 'Feat', 500, 0, 'Metamagic')
        self.assertGreater(len(meta), 20)
        self.assertTrue(all('Metamagic' in r['sub'] for r in meta))
        self.assertTrue(all('Metamagic' in r['sub'] for r in app.search('fire', 'Feat', 50, 0, 'Metamagic')), 'with a text search too')
        self.assertTrue(all(r['sub'] == 'Social' for r in app.search('', 'Trait', 500, 0, 'Social')))
        self.assertEqual(app.search('', 'Feat', 50, 0, '%'), [], 'a % in the filter is text, not a wildcard')
        elf = app.search('', 'Racial Trait', 500, 0, '=Elf')
        self.assertTrue(elf and all(r['sub'] == 'Elf' for r in elf), 'an exact race: Half Elf is not Elf')
        self.assertTrue(any(r['sub'] == 'Half Elf' for r in app.search('', 'Racial Trait', 500, 0, 'Elf')), 'without = it is a substring match')

    def test_resolve_names(self):
        hits = app.resolve_names({'items': [
            {'variants': ['Weapon Finesse'], 'cats': ['Feat']},
            {'variants': ['Dimensional Slide (Su)', 'Dimensional Slide'], 'cats': ['Racial Trait', 'Class Feature']},
            {'variants': ['Cloak of Resistance +2', 'Cloak of Resistance'], 'cats': ['Magic Item']},
            {'variants': ['No Such Thing Anywhere'], 'cats': ['Feat']},
        ]})
        self.assertEqual([h and h['name'] for h in hits],
                         ['Weapon Finesse', 'Dimensional Slide', 'Cloak of Resistance', None])
        self.assertEqual(hits[1]['cat'], 'Class Feature')

    @NEEDS_DB
    def test_weapon_and_armor_entries_carry_combat_stats(self):
        import re
        def stats(name, source=None):
            rows = [app.get_entry(name=name, cat='Magic Item')] if source is None else []
            e = rows[0]
            self.assertIsNotNone(e, name)
            return dict(re.findall(r'<dt>(.*?)</dt><dd>(.*?)</dd>', e['html']))
        chain = stats('Spiked Chain')
        self.assertEqual((chain['Damage'], chain['Critical'], chain['Type'], chain['Category']), ('1d6 (small), 2d4 (medium)', 'x2', 'piercing', 'two-handed'))
        self.assertEqual((chain['Proficiency'], chain['Weapon Group'], chain['Special']), ('exotic', 'flails', 'disarm, trip'))
        self.assertEqual(stats('Longsword')['Critical'], '19-20/x2')
        self.assertEqual(stats('Longbow')['Range'], '100 ft.')
        self.assertEqual(stats('Club')['Weapon Group'], 'hammers, thrown', 'a weapon in two groups lists both')
        mail = stats('Chainmail')
        self.assertEqual((mail['Armor Bonus'], mail['Maximum Dex Bonus'], mail['Armor Check Penalty'], mail['Arcane Spell Failure']), ('+6', '+2', '-5', '30%'))
        self.assertIn('Price', mail, 'the price and weight that were there are kept')
        self.assertEqual(stats('Buckler')['Shield Bonus'], '+1')


class ImportLink(unittest.TestCase):
    def test_rejects_non_sheet_links(self):
        for bad in ['', 'hello', 'https://example.com/sheet/123']:
            with self.assertRaises(ValueError):
                app.fetch_charactersheet(bad)

    def test_finds_id_in_sheet_url(self):
        url = 'https://charactersheet.co.uk/pathfinder/#/sheet/6a60b420ed836300029ba18d'
        self.assertEqual(app.CS_ID.search(url).group(1), '6a60b420ed836300029ba18d')


class HttpApi(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.srv = app.start_server(0)  # any free port
        cls.base = f'http://127.0.0.1:{cls.srv.server_address[1]}'

    @classmethod
    def tearDownClass(cls):
        cls.srv.shutdown()
        cls.srv.server_close()

    def call(self, path, body=None, method=None):
        req = urllib.request.Request(self.base + path, data=None if body is None else json.dumps(body).encode(),
                                     headers={'Content-Type': 'application/json'}, method=method)
        try:
            with urllib.request.urlopen(req, timeout=10) as r:
                return r.status, json.loads(r.read())
        except urllib.error.HTTPError as e:
            with e:
                return e.code, json.loads(e.read())

    def test_an_update_saves_the_window_first(self):
        # The update ends the app at once, so the window's closing event (which saves its size and place) never comes.
        order = []
        real = app.updater.apply
        app.updater.apply = lambda v: order.append('apply') or {'ok': True, 'version': '9.9'}
        app.BEFORE_UPDATE.append(lambda: order.append('save'))
        try:
            self.assertEqual(self.call('/api/update-apply', {})[0], 200)
        finally:
            app.updater.apply = real
            app.BEFORE_UPDATE.clear()
        self.assertEqual(order, ['save', 'apply'])

    def test_serves_ui(self):
        with urllib.request.urlopen(self.base + '/', timeout=10) as r:
            self.assertIn(b'js/app.js', r.read())
        with urllib.request.urlopen(self.base + '/?launch=123', timeout=10) as r:  # the window opens it with a per-launch query
            self.assertIn(b'js/app.js', r.read())

    def test_classes(self):
        status, data = self.call('/api/classes')
        self.assertEqual(status, 200)
        self.assertEqual(len(data), 32 + 18 + 1, '32 base classes + 18 prestige classes (Core Rulebook 10, APG 8) + the hand-typed unicorn charger')
        theurge = next(c for c in data if c['name'] == 'Mystic Theurge')
        self.assertTrue(theurge['prestige'])
        self.assertEqual(len(theurge['levels']), 10)
        self.assertEqual(theurge['levels'][0]['advances'], ['arcane', 'divine'])
        self.assertTrue(any('Knowledge (arcana) 3 ranks' in r for r in theurge['requirements']))
        knight = next(c for c in data if c['name'] == 'Eldritch Knight')
        self.assertNotIn('advances', knight['levels'][0], '1st level eldritch knight adds no spellcasting')

    def test_companion_data(self):
        status, data = self.call('/api/companions')
        self.assertEqual(status, 200)
        self.assertEqual(len(data['animal']['species']), 68)
        self.assertTrue(data['eidolon']['evolutions'])

    def test_summon_data(self):
        status, data = self.call('/api/summons')
        self.assertEqual(status, 200)
        self.assertEqual(set(data['families']), {'Summon Monster', "Summon Nature's Ally"})
        self.assertIn('dog', data['creatures'])

    def test_racial_favored_class_data(self):
        status, data = self.call('/api/fcb')
        self.assertEqual(status, 200)
        self.assertIn('Fighter', data['Dwarf'])

    def test_granted_spell_lists(self):
        status, data = self.call('/api/grants')
        self.assertEqual(status, 200)
        self.assertEqual(data['domain']['Fire']['spells'][0], {'name': 'Burning Hands', 'level': 1})
        self.assertEqual(data['bloodline']['Arcane']['spells'][0], {'name': 'Identify', 'level': 1, 'at': 3}, 'Core Rulebook: identify (3rd)')

    def test_save_and_load(self):
        status, r = self.call('/api/character', {'name': 'Ezren'})
        self.assertEqual(status, 200)
        self.assertEqual(self.call(f'/api/character?id={r["id"]}')[1]['name'], 'Ezren')

    def test_saves_of_one_character_at_once_do_not_collide(self):
        """Two tabs (or the save sent as a page closes) can save one character at the same moment. They used to share one .tmp file."""
        cid = self.call('/api/character', {'name': 'Kyra'})[1]['id']
        with concurrent.futures.ThreadPoolExecutor(8) as pool:
            results = list(pool.map(lambda i: self.call('/api/character', {'id': cid, 'name': f'Kyra {i}', 'pad': 'x' * 20000}), range(16)))
        self.assertEqual([s for s, _ in results], [200] * 16)
        self.assertTrue(self.call(f'/api/character?id={cid}')[1]['name'].startswith('Kyra '))
        self.assertEqual([f for f in os.listdir(app.CHAR_DIR) if f.endswith('.tmp')], [])

    def test_deleted_bin_routes(self):
        status, r = self.call('/api/character', {'name': 'Seoni'})
        self.assertEqual(self.call(f'/api/character/delete?id={r["id"]}', method='POST')[0], 200)
        status, gone = self.call('/api/deleted')
        self.assertEqual(status, 200)
        f = next(d['file'] for d in gone if d['id'] == r['id'])
        status, back = self.call(f'/api/character/restore?file={f}', method='POST')
        self.assertEqual((status, back['id']), (200, r['id']))
        self.assertEqual(self.call(f'/api/character?id={r["id"]}')[1]['name'], 'Seoni')
        self.assertEqual(self.call('/api/character/purge?file=nope.json', method='POST')[0], 500)
        self.assertEqual(self.call('/api/character/purge?file=abc-1.json', method='POST')[0], 404, 'well-formed name, no such file')

    def test_overwrites_keep_history_and_can_be_reverted(self):
        r = self.call('/api/character', {'name': 'v1'})[1]
        cid = r['id']
        hist = lambda: [h for h in self.call('/api/history')[1] if h['id'] == cid]
        self.assertEqual(hist(), [], 'a first save overwrites nothing')
        self.call('/api/character', {'id': cid, 'name': 'v2'})
        self.assertEqual([h['name'] for h in hist()], ['v1'], 'the second save keeps what it replaced')
        self.call('/api/character', {'id': cid, 'name': 'v3'})
        self.assertEqual(len(hist()), 1, 'saves within five minutes of the last copy do not pile up')
        # age the copy, so the next save is allowed to make another one
        old = os.path.join(app.HISTORY_DIR, hist()[0]['file'])
        os.rename(old, os.path.join(app.HISTORY_DIR, f'{cid}-1000.json'))
        self.call('/api/character', {'id': cid, 'name': 'v4'})
        self.assertEqual(sorted(h['name'] for h in hist()), ['v1', 'v3'])
        back = next(h for h in hist() if h['name'] == 'v1')
        self.assertEqual(self.call(f'/api/character/revert?file={back["file"]}', method='POST')[0], 200)
        self.assertEqual(self.call(f'/api/character?id={cid}')[1]['name'], 'v1')
        self.assertIn('v4', [h['name'] for h in hist()], 'going back keeps the save it replaced')
        self.assertEqual(self.call('/api/character/revert?file=nope.json', method='POST')[0], 500)

    def test_the_oldest_copy_can_be_put_back_when_history_is_full(self):
        # Going back first copies the current save into .history. With HISTORY_KEEP copies there already, that used to clear out
        # the oldest as one too many: the very copy being put back, so it failed and the copy was gone.
        cid = app.save_character({'name': 'now'})['id']
        for i in range(app.HISTORY_KEEP):
            with open(os.path.join(app.HISTORY_DIR, f'{cid}-{100 + i}.json'), 'w', encoding='utf-8') as f:
                json.dump({'id': cid, 'name': f'old{i}'}, f)
        self.assertEqual(self.call(f'/api/character/revert?file={cid}-100.json', method='POST')[0], 200)
        self.assertEqual(app.load_character(cid)['name'], 'old0')
        names = [fn for _, fn in app._history_of(cid)]
        self.assertEqual(len(names), app.HISTORY_KEEP, 'the copy put back is used up; the save it replaced takes its place')
        self.assertNotIn(f'{cid}-100.json', names)

    def test_a_save_that_is_not_a_character_is_refused(self):
        for body in ([1], 'x', 5):
            status, r = self.call('/api/character', body)
            self.assertEqual(status, 500)
            self.assertEqual(r['error'], 'That is not a character.')

    def test_history_is_pruned(self):
        cid = app.save_character({'name': 'p'})['id']
        for i in range(app.HISTORY_KEEP + 3):
            app._snapshot(cid, app._char_path(cid), force=True)
            os.rename(os.path.join(app.HISTORY_DIR, app._history_of(cid)[0][1]), os.path.join(app.HISTORY_DIR, f'{cid}-{100 + i}.json'))
        self.assertEqual(len(app._history_of(cid)), app.HISTORY_KEEP)

    def test_ui_types_ignore_the_registry(self):
        # Windows may map .js to text/plain in the registry (mimetypes reads it); module scripts then never run.
        with mock.patch('mimetypes.guess_type', return_value=('text/plain', None)), \
             mock.patch('mimetypes.guess_file_type', return_value=('text/plain', None), create=True):
            for path, want in (('/js/app.js', 'text/javascript'), ('/css/app.css', 'text/css'), ('/', 'text/html')):
                with urllib.request.urlopen(self.base + path, timeout=10) as r:
                    self.assertEqual(r.headers['Content-Type'].split(';')[0], want, path)

    def test_cache_headers(self):
        with urllib.request.urlopen(self.base + '/css/app.css', timeout=10) as r:
            self.assertEqual(r.headers['Cache-Control'], 'no-cache', 'UI files may be kept and revalidated')
            stamp = r.headers['Last-Modified']
        req = urllib.request.Request(self.base + '/css/app.css', headers={'If-Modified-Since': stamp})
        with self.assertRaises(urllib.error.HTTPError) as cm:
            urllib.request.urlopen(req, timeout=10)
        self.assertEqual(cm.exception.code, 304)
        cm.exception.close()
        with urllib.request.urlopen(self.base + '/api/classes', timeout=10) as r:
            self.assertEqual(r.headers['Cache-Control'], 'no-store', 'API answers are never cached')

    def test_errors_are_json(self):
        status, data = self.call('/api/cs-fetch?id=junk')
        self.assertEqual(status, 500)
        self.assertIn('charactersheet.co.uk', data['error'])
        self.assertEqual(self.call('/api/nope')[0], 404)

    @NEEDS_DB
    def test_search(self):
        status, data = self.call('/api/search?q=touch+attack&limit=5')
        self.assertEqual(status, 200)
        self.assertTrue(data)

    def headers(self, path, method='GET', **headers):
        req = urllib.request.Request(self.base + path, method=method, headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=10) as r:
                return r.status
        except urllib.error.HTTPError as e:
            with e:
                return e.code

    def test_other_pages_are_refused(self):
        # A web page open in a normal browser can send requests to 127.0.0.1; browsers label them, and the server refuses the labels.
        port = self.srv.server_address[1]
        self.assertEqual(self.headers('/api/characters', Origin='http://evil.example'), 403)  # fetch or form POST from another site
        self.assertEqual(self.headers('/api/character/delete?id=abc', 'POST', Origin='http://evil.example'), 403)
        self.assertEqual(self.headers('/api/characters', **{'Sec-Fetch-Site': 'cross-site'}), 403)  # <img src=...> has no Origin
        self.assertEqual(self.headers('/api/characters', **{'Sec-Fetch-Site': 'same-site'}), 403)  # another local app on a different port
        self.assertEqual(self.headers('/api/characters', Host=f'evil.example:{port}'), 403)  # DNS rebinding
        self.assertEqual(self.headers('/', Host=f'evil.example:{port}'), 403)  # the page itself too
        self.assertEqual(self.headers('/api/characters', Host='127.0.0.1:1'), 403)  # right name, wrong port
        self.assertEqual(self.headers('/', 'HEAD', Host=f'evil.example:{port}'), 403)  # HEAD is checked like GET

    def test_oversized_and_negative_bodies_are_refused(self):
        self.assertEqual(self.headers('/api/character', 'POST', **{'Content-Length': '-1'}), 500)  # would otherwise wait for the socket to close

    def test_own_page_is_allowed(self):
        port = self.srv.server_address[1]
        own = f'http://127.0.0.1:{port}'
        self.assertEqual(self.headers('/api/characters', Origin=own, **{'Sec-Fetch-Site': 'same-origin'}), 200)  # a fetch from the app
        self.assertEqual(self.headers('/api/characters', Host=f'localhost:{port}', Origin=f'http://localhost:{port}'), 200)
        self.assertEqual(self.headers('/', **{'Sec-Fetch-Site': 'none'}), 200)  # typed into the address bar
        self.assertEqual(self.headers('/api/characters'), 200)  # no browser headers at all (tests, curl)


    @NEEDS_DB
    def test_wizard_school_filters(self):
        names = lambda school: {x['name'] for x in app.spells('Wizard', '', '', school)}
        metal = names('list:metal')
        self.assertTrue({'Heat Metal', 'Chill Metal', 'Lightning Bolt', 'Magic Weapon, Greater'} <= metal, 'the Metal list is read from the rules entry, and "magic weapon (greater)" matches "Magic Weapon, Greater"')
        self.assertNotIn('Fireball', metal)
        self.assertIn('Fireball', names('desc:fire'), 'the Fire school is every spell with the fire descriptor')
        self.assertIn('Dimension Door', names('sub:teleportation'))
        self.assertIn('Fireball', names('evocation'), 'a plain school still filters by school')
        self.assertTrue(names('list:wood') and names('list:wood') != metal)
        self.assertEqual(names('list:nothing'), set(), 'an unknown list matches nothing')



class AppSettings(unittest.TestCase):
    """Where the app opens is remembered in the settings file (a temporary one here)."""

    def setUp(self):
        self.root = tempfile.mkdtemp()
        self.old = app.SETTINGS_PATH
        app.SETTINGS_PATH = os.path.join(self.root, 'settings.json')

    def tearDown(self):
        app.SETTINGS_PATH = self.old
        shutil.rmtree(self.root, ignore_errors=True)

    def test_opens_in_a_window_until_told_otherwise(self):
        self.assertEqual(app.app_settings(), {'openIn': 'window', 'autoQuit': True})
        self.assertEqual(app.set_app_settings({'openIn': 'browser'}), {'openIn': 'browser', 'autoQuit': True})
        self.assertEqual(app.app_settings()['openIn'], 'browser', 'it is remembered')
        app.write_settings({'openIn': 'nonsense', 'charDir': 'x'})
        self.assertEqual(app.app_settings()['openIn'], 'window', 'a bad value is ignored')

    def test_only_known_choices_are_accepted_and_other_settings_survive(self):
        app.write_settings({'charDir': 'somewhere'})
        with self.assertRaises(ValueError):
            app.set_app_settings({'openIn': 'fullscreen'})
        app.set_app_settings({'openIn': 'browser'})
        self.assertEqual(app.read_settings()['charDir'], 'somewhere')

    def test_closing_the_app_with_the_page_can_be_turned_off(self):
        self.assertTrue(app.app_settings()['autoQuit'], 'on by default')
        self.assertFalse(app.set_app_settings({'autoQuit': False})['autoQuit'])
        self.assertEqual(app.app_settings()['openIn'], 'window', 'the other choice is untouched')
        self.assertTrue(app.set_app_settings({'autoQuit': True})['autoQuit'])

    def test_the_app_quits_after_the_last_page_closes(self):
        now = [1000.0]
        p = app.Presence(clock=lambda: now[0])
        now[0] += 60
        self.assertFalse(p.should_quit(), 'no page yet, but it is still early')
        p.ping('a'); p.ping('b')
        now[0] += 30
        self.assertFalse(p.should_quit(), 'two pages are open')
        p.bye('a')
        now[0] += 60
        p.ping('b')
        self.assertFalse(p.should_quit(), 'one is still open')
        p.bye('b')
        now[0] += 3
        self.assertFalse(p.should_quit(), 'a refresh says goodbye and pings again at once, so wait a moment')
        p.ping('b2')
        now[0] += 5
        self.assertFalse(p.should_quit(), 'the refreshed page came back')
        p.bye('b2')
        now[0] += 9
        self.assertTrue(p.should_quit(), 'nobody came back')

    def test_a_page_that_never_says_goodbye_is_forgotten_and_a_page_that_never_opens_ends_it(self):
        now = [0.0]
        p = app.Presence(clock=lambda: now[0])
        p.ping('x')
        now[0] += 100
        self.assertFalse(p.should_quit(), 'pinged 100 seconds ago: a sleeping tab can be this quiet')
        now[0] += 60
        self.assertFalse(p.should_quit(), 'silent for 160 seconds: forgotten now, and the short wait starts')
        now[0] += 9
        self.assertTrue(p.should_quit(), 'nobody came back')
        q = app.Presence(clock=lambda: now[0])
        now[0] += 119
        self.assertFalse(q.should_quit())
        now[0] += 2
        self.assertTrue(q.should_quit(), 'the browser never opened the page')

    def test_how_the_app_starts(self):
        self.assertEqual(app.start_mode([], {}), 'window')
        self.assertEqual(app.start_mode([], {'openIn': 'browser'}), 'web')
        self.assertEqual(app.start_mode(['--window'], {'openIn': 'browser'}), 'window', '--window overrides the choice')
        self.assertEqual(app.start_mode(['--web'], {'openIn': 'window'}), 'web', '--web does too (the browser launcher uses it)')
        self.assertEqual(app.start_mode(['--browser'], {'openIn': 'browser'}), 'serve', 'the development server wins')

class SaveFolder(unittest.TestCase):
    """Choosing another folder for characters. The real default folder and settings file are swapped for temporary ones."""

    def setUp(self):
        self.root = tempfile.mkdtemp(prefix='pf-savedir-')
        self.saved = (app.CHAR_DIR, app.TRASH_DIR, app.HISTORY_DIR, app.CHAR_DIR_MISSING, app.SETTINGS_PATH, app.DEFAULT_CHAR_DIR, os.environ.pop('PF_CHAR_DIR', None))
        app.SETTINGS_PATH = os.path.join(self.root, 'settings.json')
        app.DEFAULT_CHAR_DIR = os.path.join(self.root, 'default')
        self.old = os.path.join(self.root, 'old')
        app.CHAR_DIR, app.TRASH_DIR, app.HISTORY_DIR = self.old, os.path.join(self.old, '.deleted'), os.path.join(self.old, '.history')
        os.makedirs(self.old)
        app.save_character({'id': 'aaa', 'name': 'Ann'})

    def tearDown(self):
        app.CHAR_DIR, app.TRASH_DIR, app.HISTORY_DIR, app.CHAR_DIR_MISSING, app.SETTINGS_PATH, app.DEFAULT_CHAR_DIR, env = self.saved
        if env is not None:
            os.environ['PF_CHAR_DIR'] = env
        shutil.rmtree(self.root, ignore_errors=True)

    def test_switch_copies_and_keeps_the_old_folder(self):
        app.delete_character(app.save_character({'id': 'bbb', 'name': 'Bob'})['id'])  # one in .deleted
        new = os.path.join(self.root, 'cloud', 'chars')  # does not exist yet
        r = app.set_char_dir(new)
        self.assertEqual((r['path'], r['copied'], r['custom']), (os.path.abspath(new), 1, True), 'one character copied; the deleted one goes with .deleted')
        self.assertTrue(os.path.exists(os.path.join(new, 'aaa.json')))
        self.assertEqual(len(os.listdir(os.path.join(new, '.deleted'))), 1)
        self.assertTrue(os.path.exists(os.path.join(self.old, 'aaa.json')), 'the old folder is left as it was')
        app.save_character({'id': 'ccc', 'name': 'Cy'})
        self.assertTrue(os.path.exists(os.path.join(new, 'ccc.json')), 'new saves go to the new folder')
        self.assertFalse(os.path.exists(os.path.join(self.old, 'ccc.json')))
        self.assertEqual({c['name'] for c in app.list_characters()}, {'Ann', 'Cy'})
        self.assertEqual(app.read_settings()['charDir'], os.path.abspath(new), 'the choice is remembered')

    def test_copy_off_and_nothing_overwritten(self):
        new = os.path.join(self.root, 'new')
        os.makedirs(new)
        with open(os.path.join(new, 'aaa.json'), 'w') as f:
            f.write('{"id": "aaa", "name": "Already here"}')
        self.assertEqual(app.set_char_dir(new, copy=True)['copied'], 0, 'a character with the same id is not overwritten')
        self.assertEqual(app.load_character('aaa')['name'], 'Already here')
        app.set_char_dir(self.old, copy=False)
        self.assertEqual(app.load_character('aaa')['name'], 'Ann', 'switching back without copying just looks in the old folder')

    def test_back_to_default_forgets_the_choice(self):
        app.set_char_dir(os.path.join(self.root, 'elsewhere'))
        self.assertIn('charDir', app.read_settings())
        r = app.set_char_dir('')
        self.assertEqual((r['path'], r['custom']), (app.DEFAULT_CHAR_DIR, False))
        self.assertNotIn('charDir', app.read_settings())

    def test_bad_folders_are_refused_and_nothing_changes(self):
        f = os.path.join(self.root, 'a-file')
        open(f, 'w').close()
        with self.assertRaises(ValueError):
            app.set_char_dir(f)
        self.assertEqual(app.CHAR_DIR, self.old)
        os.environ['PF_CHAR_DIR'] = self.old
        try:
            with self.assertRaises(ValueError):
                app.set_char_dir(os.path.join(self.root, 'x'))
        finally:
            del os.environ['PF_CHAR_DIR']

    def test_start_up_uses_the_choice_or_falls_back(self):
        chosen = os.path.join(self.root, 'chosen')
        os.makedirs(chosen)
        app.write_settings({'charDir': chosen})
        self.assertEqual(app._start_char_dir(), (chosen, ''))
        gone = os.path.join(self.root, 'no-such-drive', 'chars')
        app.write_settings({'charDir': gone})
        self.assertEqual(app._start_char_dir(), (app.DEFAULT_CHAR_DIR, gone), 'an unreachable folder falls back to the default and says so')
        app.write_settings({})
        self.assertEqual(app._start_char_dir(), (app.DEFAULT_CHAR_DIR, ''))
        with open(app.SETTINGS_PATH, 'w', encoding='utf-8-sig') as f:  # as saved by Notepad
            f.write('{"charDir": %s}' % json.dumps(chosen))
        self.assertEqual(app._start_char_dir(), (chosen, ''), 'a byte-order mark does not hide the setting')


class DesktopWindowApi(unittest.TestCase):
    def test_the_window_is_not_reachable_from_the_js_api(self):
        """pywebview walks every attribute reachable from the js_api object. With the window among them it never finishes: the whole app froze and
        its server stopped answering. The window is kept in a separate list instead, and the object holds methods only."""
        with open(os.path.join(ROOT, 'app.py'), encoding='utf-8') as f:
            src = f.read()
        body = src[src.index('class WindowApi'):src.index('window_api = WindowApi()')]
        self.assertNotIn('window =', body, 'no attribute on the js_api object may hold the window')
        self.assertNotIn('self.window', body)
        self.assertNotIn('window_api.window', src)
        self.assertIn('js_api=window_api', src)


class CreatureList(unittest.TestCase):
    def test_search_and_read(self):
        r = app.search_creatures('owlbear')
        self.assertEqual(r['total'], len(r['rows']))
        first = r['rows'][0]
        self.assertEqual((first['name'], first['cr'], first['size'], first['source']), ('Owlbear', '4', 'Large', 'Bestiary'))
        block = app.get_creature(first['i'])
        self.assertEqual((block['hp'], block['strength']), ('47 (5d10+20)', '19'))

    def test_filters(self):
        dragons = app.search_creatures('', 'Dragon', '5-8')
        self.assertTrue(dragons['total'] > 5)
        self.assertTrue(all(row['type'] == 'Dragon' and 5 <= app._cr_value(row['cr']) <= 8 for row in dragons['rows']))
        self.assertEqual(app.search_creatures('', '', '', 3)['rows'].__len__(), 3, 'limit caps the rows, total still counts them all')
        self.assertTrue(app.search_creatures('')['total'] > 1500)
        self.assertEqual(app._cr_value('1/2'), 0.5)

    def test_paging_and_type_counts(self):
        first = app.search_creatures('', '', '', 5)
        second = app.search_creatures('', '', '', 5, 5)
        self.assertEqual(len(first['rows']), 5)
        self.assertTrue({r['i'] for r in first['rows']}.isdisjoint({r['i'] for r in second['rows']}), 'offset moves on to the next rows')
        self.assertEqual(sum(first['types'].values()), first['total'], 'the type counts add up to everything that matched')
        dragons = app.search_creatures('', 'Dragon', '', 5)
        self.assertEqual(dragons['types'], first['types'], 'the type counts ignore the type filter, so the side list keeps all its types')
        self.assertTrue(dragons['total'] < first['total'])
        self.assertEqual(sum(app.search_creatures('wyvern')['types'].values()), app.search_creatures('wyvern')['total'])

    def test_missing_creature_is_not_found(self):
        with self.assertRaises(FileNotFoundError):
            app.get_creature(10 ** 6)


class GoogleSheetLinks(unittest.TestCase):
    def test_link_and_tab(self):
        sid = '1DkPwfR5IdcJ0Bk9NhUnBA7iXTUF-aQl4kqaCRj50Tps'
        self.assertEqual(app.parse_sheet_ref(f'https://docs.google.com/spreadsheets/d/{sid}/edit?gid=0#gid=0'), (sid, '0'))
        self.assertEqual(app.parse_sheet_ref(f'https://docs.google.com/spreadsheets/d/{sid}/edit#gid=77'), (sid, '77'))
        self.assertEqual(app.parse_sheet_ref(sid), (sid, '0'))
        self.assertIsNone(app.parse_sheet_ref('https://example.com/evil'))
        self.assertIsNone(app.parse_sheet_ref(''))

    def test_bad_link_is_an_error_not_a_request(self):
        with self.assertRaises(ValueError):
            app.fetch_gsheet('not a link')


if __name__ == '__main__':
    unittest.main()


class DiscordRelay(unittest.TestCase):
    """The roll relay only talks to discord.com webhooks; these cases fail before any network call."""

    def test_rejects_other_hosts_and_empty_rolls(self):
        for url in ('https://evil.example/api/webhooks/1/abc', 'http://discord.com/api/webhooks/1/abc',
                    'https://discord.com.evil.example/api/webhooks/1/abc', ''):
            with self.assertRaises(ValueError):
                app.post_discord({'url': url, 'content': 'hi'})
        with self.assertRaises(ValueError):
            app.post_discord({'url': 'https://discord.com/api/webhooks/1/abc', 'content': '  '})

    def test_accepts_real_webhook_shapes(self):
        for url in ('https://discord.com/api/webhooks/123456/abc-DEF_1', 'https://discordapp.com/api/v10/webhooks/1/x'):
            self.assertTrue(app.WEBHOOK.match(url), url)


class CustomSounds(unittest.TestCase):
    """Players can add their own audio files to the sound effects (any number per effect, stored on disk)."""

    @classmethod
    def setUpClass(cls):
        cls.dir = tempfile.mkdtemp(prefix='pf-test-sounds-')
        cls.old = app.SOUND_DIR
        app.SOUND_DIR = cls.dir

    @classmethod
    def tearDownClass(cls):
        app.SOUND_DIR = cls.old
        shutil.rmtree(cls.dir, ignore_errors=True)

    def setUp(self):
        for f in os.listdir(self.dir):
            os.remove(os.path.join(self.dir, f))

    def test_add_several_read_remove_one_and_restore(self):
        self.assertEqual(app.list_sounds(), {'levelUp': [], 'heal': [], 'fullHeal': [], 'hit': []})
        app.save_sound('hit', b'ID3one', 'audio/mpeg', 'ouch one.mp3')
        out = app.save_sound('hit', b'OggStwo', 'audio/ogg', 'bang!.ogg')
        self.assertEqual([s['label'] for s in out['hit']], ['ouch one', 'bang'], 'labels are the file names, made safe')
        self.assertEqual(out['heal'], [], 'other effects are untouched')
        first, second = [s['id'] for s in out['hit']]
        self.assertEqual(app.read_sound('hit', first), (b'ID3one', 'audio/mpeg'))
        self.assertEqual(app.read_sound('hit', second), (b'OggStwo', 'audio/ogg'))
        self.assertEqual([s['id'] for s in app.delete_sound('hit', first)['hit']], [second], 'removes only that one')
        app.save_sound('hit', b'RIFFwav', 'audio/wav', 'c.wav')
        self.assertEqual(app.delete_sound('hit'), {'levelUp': [], 'heal': [], 'fullHeal': [], 'hit': []}, 'no id = back to the built-ins')
        self.assertEqual(os.listdir(self.dir), [])
        with self.assertRaises(FileNotFoundError):
            app.read_sound('hit', first)

    def test_rejects_bad_names_types_sizes_and_ids(self):
        for name in ('../evil', 'heal.mp3', 'nope', ''):
            with self.assertRaises(ValueError):
                app.save_sound(name, b'x', 'audio/mpeg', 'a.mp3')
        with self.assertRaises(ValueError):
            app.save_sound('heal', b'x', 'text/html', 'a.html')
        with self.assertRaises(ValueError):
            app.save_sound('heal', b'', 'audio/mpeg', 'a.mp3')
        with self.assertRaises(ValueError):
            app.save_sound('heal', b'x' * (app.MAX_SOUND + 1), 'audio/mpeg', 'a.mp3')
        self.assertEqual(os.listdir(self.dir), [])
        app.save_sound('heal', b'abc', 'audio/mpeg', 'a.mp3')
        for bad in ('../x', '..', 'zzzzzzzz', ''):
            with self.assertRaises(FileNotFoundError):
                app.read_sound('heal', bad)

    def test_an_effect_holds_a_limited_number(self):
        for n in range(app.MAX_PER_SOUND):
            app.save_sound('heal', b'abc', 'audio/mpeg', f'{n}.mp3')
        with self.assertRaises(ValueError):
            app.save_sound('heal', b'abc', 'audio/mpeg', 'one too many.mp3')
        self.assertEqual(len(app.list_sounds()['heal']), app.MAX_PER_SOUND)
        app.save_sound('hit', b'abc', 'audio/mpeg', 'other effect still ok.mp3')

    def test_label_cleaning(self):
        out = app.save_sound('levelUp', b'abc', 'audio/mpeg', '../../C:/evil\\name <script>.mp3')
        label = out['levelUp'][0]['label']
        self.assertTrue(label and all(ch.isalnum() or ch in ' .-' for ch in label), label)
        self.assertEqual(app.save_sound('fullHeal', b'abc', 'audio/mpeg', '')['fullHeal'][0]['label'], 'My sound')


class PortChoice(unittest.TestCase):
    def test_a_busy_port_is_skipped(self):
        # Another program listening on our port, the way a leftover "python -m http.server 8765" did. http.server sets
        # SO_REUSEADDR, and on Windows that let the app bind the same port anyway and open its window on the other program's page.
        other = socket.socket()
        other.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        other.bind(('127.0.0.1', 0))
        other.listen()
        busy = other.getsockname()[1]
        try:
            if sys.platform == 'win32':
                with self.assertRaises(OSError):
                    app.start_server(busy)
            srv = app.start_server_from(busy)
            try:
                port = srv.server_address[1]
                self.assertNotEqual(port, busy)
                self.assertTrue(busy < port < busy + 20)
                with urllib.request.urlopen(f'http://127.0.0.1:{port}/api/categories', timeout=10) as r:
                    self.assertEqual(r.status, 200)
            finally:
                srv.shutdown()
                srv.server_close()
        finally:
            other.close()


class EntriesBatch(unittest.TestCase):
    """The Spells tab asks for every spell on the page at once."""

    @NEEDS_DB
    def test_batch_returns_the_entries_asked_for_and_skips_missing_ones(self):
        hits = app.search('fireball', 'Spell', 2)
        ids = [h['id'] for h in hits][:2]
        self.assertTrue(ids)
        srv = app.start_server(0)
        try:
            base = f'http://127.0.0.1:{srv.server_address[1]}'
            with urllib.request.urlopen(f'{base}/api/entries?ids={",".join(map(str, ids))},99999999,abc', timeout=10) as r:
                got = json.loads(r.read())
            self.assertEqual([e['id'] for e in got], ids)
            self.assertTrue(all('html' in e and 'meta' in e for e in got))
        finally:
            srv.shutdown()
            srv.server_close()


@NEEDS_DB
class MagicGearPickers(unittest.TestCase):
    def test_weapons_are_found_by_what_their_text_names(self):
        names = [r['name'] for r in app.magic_gear('weapon')]
        for n in ('Flame Tongue', 'Frost Brand', 'Holy Avenger'):
            self.assertIn(n, names)
        self.assertFalse([n for n in names if n.lower().startswith('rod ')], 'rods are not weapons')
        self.assertEqual([r['name'] for r in app.magic_gear('weapon', 'flame tongue')], ['Flame Tongue'])

    def test_armor_picker_lists_armor_and_shields_not_rings(self):
        names = [r['name'] for r in app.magic_gear('armor')]
        for n in ('Elven Chain', 'Mithral Shirt', 'Darkwood Shield', 'Armor Of Insults'):
            self.assertIn(n, names)
        self.assertNotIn('Ring of Protection +1', names)
        self.assertTrue(all('html' not in r for r in app.magic_gear('armor')), 'the page text is not sent')
