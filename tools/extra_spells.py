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
]
