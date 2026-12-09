"""Spells typed in by hand, for books neither the PSRD data nor the spell spreadsheet (tools/sources/spells.tsv) cover.

Each row uses the spreadsheet's column names, so `build_data.spell_entry` turns it into an entry the same way.
`build_data.py` gives them the last ids, in this list's order (see `late` in `write_db`). Add new rows at the END, then rebuild,
so no saved id moves.
"""

USH = "Undead Slayer's Handbook"

SPELLS = [
    dict(name='Life Shield', school='conjuration', subschool='healing', descriptor='',
         spell_level='cleric 3, druid 3, hunter 3, oracle 3, paladin 2, warpriest 3',
         casting_time='1 standard action', components='S, DF', range='personal', area='', effect='', targets='you',
         duration='1 minute/level or until discharged', saving_throw='', spell_resistence='', source=USH,
         short_description='Undead that hit you in melee take positive energy damage.',
         description='A field of positive energy surrounds you. Whenever an undead creature hits you with a melee attack, '
                     'it takes positive energy damage equal to half the damage it dealt you, counted after your damage reduction, '
                     'resistances and other defenses. Once this spell has dealt 5 points of damage per caster level (maximum 50), '
                     'it is discharged.'),
    dict(name='Empower Holy Water', school='transmutation', subschool='', descriptor='good',
         spell_level='alchemist 2, bard 2, investigator 2, paladin 1, skald 2',
         casting_time='1 standard action', components='V, S', range='touch', area='', effect='',
         targets='one or more vials of holy water', duration='1 minute/level', saving_throw='none (object)', spell_resistence='no',
         source=USH, short_description='Holy water deals extra positive energy damage to undead.',
         description='You empower one vial of holy water, two at caster level 8th and three at 12th. When an empowered vial is thrown at '
                     'an undead creature, a direct hit deals bonus damage equal to your caster level (maximum +10), and creatures in the '
                     'splash take half that (maximum +5). The bonus is positive energy damage and does not harm living creatures.'),
    dict(name='Sphere of Warding', school='abjuration', subschool='', descriptor='',
         spell_level='cleric 5, inquisitor 4, oracle 5, warpriest 5, witch 5',
         casting_time='1 standard action', components='V, S, DF', range='touch', area='',
         effect='10-ft.-radius sphere emanating from point touched', targets='', duration='1 hour/level',
         saving_throw='Will negates (see text)', spell_resistence='yes', source=USH,
         short_description='A sphere that bars and burns incorporeal creatures and ends possession.',
         description='A glowing sphere of orbiting energy harms incorporeal creatures. An incorporeal creature must succeed at a Will save '
                     'to enter the sphere; on a failure it cannot pass through, as if the sphere were a wall of force. One that succeeds '
                     'may pass through at will, but if it ends its turn inside it takes 1d6 + 1 per caster level (maximum +10) force damage. '
                     'A creature possessing another’s body (magic jar or a similar effect) that enters the sphere is ejected at once: the '
                     'possession ends, the host’s spirit returns to its body if it can, the body stays in the sphere, and the possessor takes '
                     'the force damage (no save) and is pushed outside the sphere.'),
]
