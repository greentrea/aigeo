"""Rebuild the FIRN country table from the pinned OWID CSV in imagery/README.md."""
import csv, hashlib, json, pathlib, sys
source = pathlib.Path(sys.argv[1])
if hashlib.sha256(source.read_bytes()).hexdigest() != '300fb68fe6b0d514ed7f5cf773df77d7e24a495438d84b76e2f39eba1584a0f7':
    raise ValueError('Check the data vintage before updating the comparison')
table = {}
with source.open(encoding='utf-8') as stream:
    for row in csv.DictReader(stream):
        if row['year'] != '2023' or not row['cumulative_co2']:
            continue
        code = 'WORLD' if row['country'] == 'World' else row['iso_code']
        if not code:
            continue
        table[code] = dict(name=row['country'], people=int(row['population'] or 0),
                           totalMt=float(row['consumption_co2']) if row['consumption_co2'] else None,
                           perPerson=float(row['consumption_co2_per_capita']) if row['consumption_co2_per_capita'] else None,
                           historicalMt=float(row['cumulative_co2']))
assert len(table) == 221 and sum(v['totalMt'] is not None for v in table.values()) == 121
out = pathlib.Path(__file__).resolve().parents[1] / 'src' / 'emissions-2023.json'
out.write_text('{\n'+',\n'.join('  '+json.dumps(k)+': '+json.dumps(v,ensure_ascii=False) for k,v in table.items())+'\n}\n',encoding='utf-8')
