"""Tests for the build-time parsers in tools/archetypes.py and tools/companions.py (no source data needed)."""
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'tools'))
from archetypes import class_skill_changes, first_level, parse_archetype, parse_targets  # noqa: E402
from companions import parse_abilities, parse_attacks, qualities  # noqa: E402
from extra_entries import ENTRIES  # noqa: E402
from racetraits import replaced_traits  # noqa: E402


def names(phrase):
    return [t['name'] for t in parse_targets(phrase)]


class ReplacedFeatures(unittest.TestCase):
    def test_list_with_and(self):
        self.assertEqual(names('uncanny dodge, improved uncanny dodge, and damage reduction'),
                         ['uncanny dodge', 'improved uncanny dodge', 'damage reduction'])

    def test_levels(self):
        t = parse_targets('the arcanist exploits gained at 1st and 9th levels')
        self.assertEqual([(x['name'], x['levels']) for x in t], [('arcanist exploit', [1, 9])])
        t = parse_targets('the 1st-, 7th-, and 13th-level bonus feats')
        self.assertEqual([(x['name'], x['levels']) for x in t], [('bonus feat', [1, 7, 13])])

    def test_numbered_continuation(self):
        self.assertEqual(names('armor training 1, 2, 3, and 4'),
                         ['armor training 1', 'armor training 2', 'armor training 3', 'armor training 4'])

    def test_possessive_kept_with_fallback(self):
        t = parse_targets("the witch's hex gained at 1st level")[0]
        self.assertEqual(t['name'], "witch's hex")
        self.assertIn('hex', t['parts'])
        self.assertEqual(parse_targets("hunter's bond")[0]['name'], "hunter's bond")

    def test_names_containing_and(self):
        t = parse_targets('tongue of the sun and moon')[0]
        self.assertEqual(t['name'], 'tongue of the sun and moon')
        self.assertEqual(t['parts'], ['tongue of the sun', 'moon'])

    def test_first_level(self):
        self.assertEqual(first_level('At 3rd level, an acrobat can reroll'), 3)
        self.assertEqual(first_level('Beginning at 11th level, she'), 11)
        self.assertIsNone(first_level('A kensai is proficient with'))


class ClassSkills(unittest.TestCase):
    def test_add_and_remove(self):
        cs = class_skill_changes('At 1st level, an urban ranger adds Disable Device and Knowledge (local) to his list of class skills '
                                 'and removes Handle Animal and Knowledge (nature) from his list of class skills.')
        self.assertEqual(cs, {'add': ['Disable Device', 'Knowledge (local)'], 'remove': ['Handle Animal', 'Knowledge (nature)']})

    def test_but_does_not_gain(self):
        cs = class_skill_changes('A cutthroat gains Diplomacy, Knowledge (nobility), and Linguistics as class skills, '
                                 'but does not gain Knowledge (dungeoneering), Knowledge (geography), or Survival as class skills.')
        self.assertEqual(cs['add'], ['Diplomacy', 'Knowledge (nobility)', 'Linguistics'])
        self.assertEqual(cs['remove'], ['Knowledge (dungeoneering)', 'Knowledge (geography)', 'Survival'])

    def test_rather_than(self):
        cs = class_skill_changes('A underground druid adds Knowledge (dungeoneering) rather than Knowledge (geography) as a class skill.')
        self.assertEqual(cs, {'add': ['Knowledge (dungeoneering)'], 'remove': ['Knowledge (geography)']})

    def test_all_knowledge(self):
        self.assertEqual(len(class_skill_changes('A spirit guide gains all Knowledge skills as class skills.')['add']), 10)

    def test_unrelated_sentences_ignored(self):
        self.assertEqual(class_skill_changes('She gains a +2 bonus on Stealth checks.'), {'add': [], 'remove': []})


class Archetype(unittest.TestCase):
    def test_parse(self):
        a = parse_archetype('Test', 'Rogue', '<p>Quick and sly. Very sly.</p>', [
            ('ability', 'Expert Acrobat', '<p>At 1st level, ... This ability replaces trapfinding.</p>', None),
            ('section', 'Rogue Talents', '<p>The following rogue talents complement the acrobat archetype: x.</p>', None),
            ('section', 'Diminished Spellcasting', '<p>One fewer spell of each level.</p>', None),
        ])
        self.assertEqual(a['description'], 'Quick and sly. Very sly.')
        f = a['features']
        self.assertEqual((f[0]['level'], [t['name'] for t in f[0]['replaces']], f[0]['advice']), (1, ['trapfinding'], False))
        self.assertTrue(f[1]['advice'])
        self.assertTrue(a['diminished'])


class CompanionParsing(unittest.TestCase):
    def test_attacks(self):
        self.assertEqual(parse_attacks('bite (1d4), 2 hooves* (1d6)'), [
            dict(name='bite', count=1, dice='1d4', extra='', secondary=False),
            dict(name='hoof', count=2, dice='1d6', extra='', secondary=True)])
        self.assertEqual(parse_attacks('bite (1d6 plus trip)')[0]['extra'], 'plus trip')

    def test_abilities(self):
        self.assertEqual(parse_abilities('Str 10, Dex 12, Con 15, Int —, Wis 12, Cha 10'),
                         dict(str=10, dex=12, con=15, int=None, wis=12, cha=10))
        self.assertEqual(parse_abilities('Str +4, Dex -2, Con +2.'), dict(str=4, dex=-2, con=2))

    def test_footnote_removed(self):
        self.assertEqual(qualities('low-light vision, scent. *This is a secondary natural attack'), 'low-light vision, scent')


class ExtraEntries(unittest.TestCase):
    def test_hand_typed_entries_are_complete_and_unique(self):
        keys = [(cat, sub, name) for cat, sub, name, source, text in ENTRIES]
        self.assertEqual(len(keys), len(set(keys)), 'one entry per category, sub and name')
        self.assertTrue(all(text.strip().endswith('.') for *_, text in ENTRIES), 'every entry has its full text')
        kitsune = [name for cat, sub, name, *_ in ENTRIES if sub == 'Kitsune']
        self.assertEqual(len(kitsune), 17, 'the alternate kitsune racial traits (Gregarious comes from the book data)')


class AlternateRacialTraits(unittest.TestCase):
    def test_what_a_trait_replaces(self):
        self.assertEqual(replaced_traits('<p>It helps. This racial trait replaces agile.</p>'), ['agile'])
        self.assertEqual(replaced_traits('This racial trait replaces the obsessive racial trait.'), ['obsessive'])
        self.assertEqual(replaced_traits('This racial trait replaces agile as well as a kitsune normal languages.'), ['agile', 'kitsune normal languages'])
        self.assertEqual(replaced_traits('This racial trait replaces keen senses and alters the halfling language racial trait.'), ['keen senses'])
        self.assertEqual(replaced_traits('This racial trait replaces the +2 bonus to any one ability score, the bonus feat, and the skilled traits.'),
                         ['+2 bonus to any one ability score', 'bonus feat', 'skilled'])
        self.assertEqual(replaced_traits('A standard racial trait.'), [])


class Drawbacks(unittest.TestCase):
    HTML = ('<p>Drawbacks are traits in reverse.</p><h4>Attached</h4><p>You take a &mdash;1 penalty.</p>'
            '<h4>Power-Hungry</h4><p>You crave power.</p><h4>Empty</h4>')

    def test_split_by_heading(self):
        from build_data import split_drawbacks
        self.assertEqual(split_drawbacks(self.HTML), [('Attached', '<p>You take a &mdash;1 penalty.</p>'), ('Power-Hungry', '<p>You crave power.</p>')],
                         'the intro is skipped, and a heading with no text is left out')

    def test_tag_existing_traits_and_add_missing(self):
        from build_data import tag_drawbacks
        entries = [dict(cat='Rules', sub='', name='Drawbacks', source='Ultimate Campaign', html=self.HTML),
                   dict(cat='Trait', sub='', name='Attached', source='Ultimate Campaign', html='<p>x</p>'),
                   dict(cat='Racial Trait', sub='Dwarf', name='Power-Hungry', source='x', html='')]
        import extra_drawbacks
        self.assertEqual(tag_drawbacks(entries), 2 + len(extra_drawbacks.DRAWBACKS), 'the two in the rules entry, plus the typed-in ones')
        del entries[4:]  # keep the checks below to the rules entry's two
        self.assertEqual(entries[1]['sub'], 'Drawback', 'the trait already in the books gets the category')
        self.assertEqual(entries[2]['sub'], 'Dwarf', 'a racial trait of the same name is left alone')
        self.assertEqual([(e['cat'], e['sub'], e['name']) for e in entries[3:]], [('Trait', 'Drawback', 'Power-Hungry')], 'one the books lack is added')

    def test_typed_in_drawbacks(self):
        from build_data import add_extra_drawbacks
        import extra_drawbacks
        names = [n for n, _, _ in extra_drawbacks.DRAWBACKS]
        self.assertEqual(len(names), len(set(names)), 'no name twice')
        self.assertTrue(all(src and text.endswith('.') for _, src, text in extra_drawbacks.DRAWBACKS), 'each has a source and a full sentence')
        entries = [dict(cat='Trait', sub='Drawback', name='Sleepy', source='x', html='')]
        self.assertEqual(add_extra_drawbacks(entries, [('Sleepy', 'Q', 'A.'), ('Anxious', 'Q', 'B.')]), 1, 'a name already there is skipped')
        self.assertEqual((entries[1]['sub'], entries[1]['name'], entries[1]['source'], entries[1]['html']), ('Drawback', 'Anxious', 'Q', '<p>B.</p>'))


    def test_aon_spell_page(self):
        import json
        from aon_spells import norm, parse_spell
        from build_data import merge_aon_spells
        with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fixtures', 'aon', 'sphere_of_warding.html'), encoding='utf-8') as f:
            row = parse_spell('Sphere of Warding', f.read())
        self.assertEqual((row['school'], row['spell_level'], row['components'], row['range']),
                         ('abjuration', 'cleric 5, inquisitor 4, oracle 5, warpriest 5, witch 5', 'V, S, DF', 'touch'))
        self.assertEqual((row['effect'], row['targets'], row['duration'], row['saving_throw'], row['spell_resistence']),
                         ('10-ft.-radius sphere emanating from point touched', '', '1 hour/level', 'Will negates (see text)', 'yes'))
        self.assertEqual(row['source'], "Undead Slayer's Handbook", 'the page number is dropped')
        self.assertEqual(row['description_formated'].count('<p>'), 2, 'one paragraph per <br /><br />')
        self.assertIn('<i>wall of force</i>', row['description_formated'], 'italics stay, links go')
        self.assertNotIn('<a', row['description_formated'])
        self.assertEqual(norm('Summon Monster 3'), norm('Summon Monster III'), 'AoN numbers some spells with digits')
        from aon_spells import list_summaries
        page = '<b><a href="SpellDisplay.aspx?ItemName=Life Shield"><img src="x"> Life Shield</a></b>: Ward yourself.<br /></span>'
        self.assertEqual(list_summaries(page), {'Life Shield': 'Ward yourself.'})
        from build_data import parse_level_text, spell_entry, split_restriction
        self.assertEqual(split_restriction('cleric 1, warpriest 1 (Abadar)'), ('cleric 1, warpriest 1', 'Abadar'))
        self.assertEqual(split_restriction('summoner (unchained) 2'), ('summoner (unchained) 2', ''), 'a class name in brackets is not a restriction')
        self.assertEqual(parse_level_text('cleric 1, warpriest 1 (Abadar)'), {'Cleric': 1, 'Warpriest': 1}, 'the last class is kept')
        e = spell_entry(dict(row, spell_level='cleric 1 (Abadar)', short_description='Force the truth.'))
        self.assertEqual(json.loads(e['meta'])['restricted'],
                         dict(kind='god', name='Abadar', text='Only worshipers of Abadar can learn this spell'))
        self.assertTrue(e['html'].startswith('<p class="spell-restricted">'), 'the warning comes before the stat block')
        e = spell_entry(dict(row, spell_level='bard 3, skald 3 (Taldan)'))
        self.assertEqual(json.loads(e['meta'])['restricted']['kind'], 'race', 'a culture is a race restriction')
        self.assertNotIn('restricted', json.loads(spell_entry(row)['meta']), 'an open spell has none')

        entries = [dict(cat='Spell', sub='x', name='Sphere of Warding', source='x', html='', meta='{}')]
        self.assertEqual(merge_aon_spells(entries, [row]), 0, 'a spell already there is skipped')
        entries = []
        self.assertEqual(merge_aon_spells(entries, [dict(row, name='Other'), row]), 2)
        self.assertEqual(json.loads(entries[1]['meta'])['levels']['Inquisitor'], 4)
        self.assertEqual([(e['late'], e['order']) for e in entries], [(2, 0), (2, 1)], 'ids after every other entry, in file order')


class GrantedSpells(unittest.TestCase):
    NAMES = {n.lower(): n for n in ["Burning Hands", "Produce Flame", "Identify", "Cat's Grace, Mass", "Elemental Body IV",
                                    "Summon Monster V", "Geas/Quest", "Blindness/Deafness", "Protection From Evil",
                                    "Protection From Law", "Bless Water", "Curse Water", "Repel Metal Or Stone", "Charm Animal"]}

    def parse(self, text, explicit=False):
        from grants import parse_spells
        return parse_spells(text, self.NAMES, explicit)

    def test_domain_list_gives_spell_levels(self):
        self.assertEqual(self.parse('<p>1st&mdash;<i>burning hands</i>, 2nd&mdash;<i>produce flame</i>, 7th&mdash;<i>elemental body IV</i> (fire only).</p>'),
                         [{'name': 'Burning Hands', 'level': 1}, {'name': 'Produce Flame', 'level': 2},
                          {'name': 'Elemental Body IV', 'level': 7, 'note': 'fire only'}])

    def test_bloodline_list_gives_class_levels(self):
        got = self.parse('identify (3rd), summon monster V (fire elementals only, 5th), cat\'s grace (mass)* (7th).', explicit=True)
        self.assertEqual(got, [{'name': 'Identify', 'level': 1, 'at': 3},
                               {'name': 'Summon Monster V', 'level': 2, 'at': 5, 'note': 'fire elementals only'},
                               {'name': "Cat's Grace, Mass", 'level': 3, 'at': 7}], 'the nth spell is an nth-level spell')

    def test_names_with_slashes_and_odd_wording(self):
        names = [s['name'] for s in self.parse('2nd&mdash;geas, 4th&mdash;blindness/deafness, 6th&mdash;bless water/curse water, '
                                               '8th&mdash;protection from evil/law, 10th&mdash;repel metal and stone, 12th&mdash;charm animals')]
        self.assertEqual(names, ['Geas/Quest', 'Blindness/Deafness', 'Bless Water', 'Curse Water', 'Protection From Evil',
                                 'Protection From Law', 'Repel Metal Or Stone', 'Charm Animal'])

    def test_unknown_spell_is_kept_and_marked(self):
        self.assertEqual(self.parse('1st&mdash;fist of stone'), [{'name': 'Fist of stone', 'level': 1, 'missing': True}])


if __name__ == '__main__':
    unittest.main()
