"""Regression checks for time alignment, groundwater exclusion and source quality."""
import importlib.util
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
def load(name, file):
    spec = importlib.util.spec_from_file_location(name, ROOT / file)
    mod = importlib.util.module_from_spec(spec)
    sys.modules[name] = mod
    spec.loader.exec_module(mod)
    return mod
A = load('atlas_for_romandie_tests', 'scripts/refresh-atlas.py')
R = load('romandie_for_tests', 'scripts/data/providers/romandie.py')

class SourceSemantics(unittest.TestCase):
    def test_daily_export_uses_local_interval_end(self):
        csv = '"ISO Date";"Excel Date";"Unix Date";"Debit []"\n2015-01-01T00:00:00+01:00;42005;1420066800;0.97300157\n2015-01-02T00:00:00+01:00;42006;1420153200;NAN\n2037-02-07T06:28:16+01:00;0;0;1\n'
        self.assertEqual(R.csv_archive(csv, A), [{'date': '2014-12-31', 'value': .97300157}])

    def test_monthly_reference_excludes_sparse_daily_months(self):
        rows = [{'date': f'2024-01-{d:02}', 'value': 2.0} for d in range(1, 26)]
        rows += [{'date': f'2024-02-{d:02}', 'value': 99.0} for d in range(1, 20)]
        self.assertEqual(R.monthly_archive(rows, A), [{'date': '2024-01-15', 'value': 2.0}])

    def test_surface_temperature_map_excludes_piezometers(self):
        page = '''<p class='map_titre'>Température</p>
        my_map_2.feature_add(114, 6.7252101582357, 46.955841311607, "vh_temperature_9", "La Noiraigue, Noiraigue");
        my_map_2.feature_add(190, 6.8688117834401, 46.951481744048, "vh_temperature_piezo_10", "Plaine d\\'Areuse - Piezo");
        <p class='map_titre'>Précipitations</p>
        my_map_3.feature_add(900, 6.8, 46.9, "rain_10", "Rain");'''
        self.assertEqual(list(R.map_stations(page)), ['114'])
        self.assertEqual(R.map_stations(page)['114']['longitude'], 6.7252101582357)

    def test_native_discharge_units_in_current_plots_and_exports(self):
        import json
        page = """<table class='tb_valeurs_90'><tr><th>Mesures</th>
        <th><B>Débit</B><BR>28.10.2026 09:15<BR>l/s</th></tr>
        <tr><td>Dernière mesure</td><td>16 l/s</td></tr></table>"""
        self.assertEqual(R.current_rows(page, A)['Q']['value'], .016)
        self.assertAlmostEqual(R.current_rows(page.replace('l/s', 'l/min').replace('16 l/min', '64 l/min'), A)['Q']['value'], 64 / 60000)
        plot = {'options': {'title_left': 'l/s', 'title_left_color': 'black'},
                'layers': [{'type': 'line', 'color': 'black', 'x_offset': 1793174400,
                            'x_span': 600, 'y_offset': 0, 'y_span': 20,
                            'values': [{'x': 0, 'y': .8}]}]}
        script = 'plot.parameters = JSON.parse(' + json.dumps(json.dumps(plot)) + ');'
        self.assertEqual(R.chart_samples(script, A)['Q'][0]['value'], .016)
        csv = '"ISO Date";"Excel Date";"Unix Date";"Debit [l/s]"\n2024-01-02T00:00:00+01:00;0;0;16\n'
        self.assertEqual(R.csv_archive(csv, A)[0]['value'], .016)

    def test_oasi_provisional_values_do_not_enter_final_references(self):
        location = {'data': [
            {'date': '2024-01-15T00:00:00', 'values': [{'value': 2, 'num': 31, 'temporary': 1}]},
            {'date': '2024-02-15T00:00:00', 'values': [{'value': 3, 'num': 29, 'temporary': 0}]},
            {'date': '2024-03-15T00:00:00', 'values': [{'num': 0}]}]}
        self.assertEqual([p['value'] for p in R.oasi_points(location, A)], [2, 3])
        self.assertEqual([p['value'] for p in R.oasi_points(location, A, True)], [3])

if __name__ == '__main__':
    unittest.main()
