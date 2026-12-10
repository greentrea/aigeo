"""Public VH (GE/NE/VD/JU), OASI TI and FR availability collectors.

Coordinates, observations and numerical chart data come from the source itself.
No station is geocoded from its name and no velocity is inferred from discharge.
Only public, validated daily exports / final monthly OASI values enter references.
"""
import calendar
import concurrent.futures as futures
import csv
import datetime as dt
import html
import io
import json
import math
import re
from urllib.parse import urlencode
from zoneinfo import ZoneInfo

TZ = ZoneInfo('Europe/Zurich')
VH = {'GE': 'https://www.vhg.ch/xt_vh_718536/',
      'NE': 'https://www.vhne.ch/xt_vh_718536/',
      'VD': 'https://www.vhv.ch/xt_vh_718536/',
      'JU': 'https://www.vhju.ch/xt_vh_718536/'}
OASI = 'https://www.oasi.ti.ch/web/rest/'
UNITS = {'Q': 'm³/s', 'H': 'm', 'T': '°C'}


def empty():
    return {'stations': [], 'references': {}, 'temperatureReferences': {},
            'series': {}, 'sources': []}


def clean(value):
    return re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]*>', ' ', str(value)))).strip()


def parameter(label):
    label = clean(label).lower().replace(' ', '')
    if 'débit' in label or 'debit' in label or label in ('m3/s', 'm³/s', 'l/s', 'l/min'):
        return 'Q'
    if 'temp' in label or '°c' in label:
        return 'T'
    if 'niveau' in label or label in ('m', 'msm', 'm.s.m.'):
        return 'H'
    return None


def flow_factor(unit):
    """Convert explicitly declared native discharge units to m³/s."""
    unit = clean(unit).lower().replace(' ', '').replace('³', '3').replace('ℓ', 'l').replace('^', '')
    return {'m3/s': 1.0, 'l/s': .001, 'l/min': 1 / 60000}.get(unit)


def map_stations(page):
    """Surface-water map sections contain exact original WGS84 coordinates."""
    result = {}
    headings = list(re.finditer(r'<p\b[^>]*class=[\"\']map_titre[\"\'][^>]*>(.*?)</p>', page, re.S | re.I))
    pattern = r'feature_add\(\s*(\d+)\s*,\s*([\d.-]+)\s*,\s*([\d.-]+)\s*,\s*"((?:\\.|[^"\\])*)"\s*,\s*"((?:\\.|[^"\\])*)"'
    for i, heading in enumerate(headings):
        title = clean(heading.group(1)).lower()
        if not any(x in title for x in ('débit', 'debit', 'niveau', 'température', 'basses-eaux')):
            continue
        section = page[heading.end():headings[i + 1].start() if i + 1 < len(headings) else len(page)]
        for match in re.finditer(pattern, section):
            sid, lon, lat, marker, name = match.groups()
            # Groundwater temperature is published in the same temperature map.
            if 'piezo' in marker.lower() or 'piezo' in name.lower() or 'piézo' in name.lower():
                continue
            name = html.unescape(name.replace("\\'", "'").replace('\\"', '"').replace('\\/', '/'))
            result[sid] = {'id': sid, 'name': name, 'longitude': float(lon), 'latitude': float(lat)}
    return result


def current_rows(page, a):
    result = {}
    for table in re.findall(r'<table\b[^>]*class=[\"\']tb_valeurs_90[\"\'][^>]*>(.*?)</table>', page, re.S | re.I):
        rows = re.findall(r'<tr\b[^>]*>(.*?)</tr>', table, re.S | re.I)
        if not rows:
            continue
        heads = re.findall(r'<th\b[^>]*>(.*?)</th>', rows[0], re.S | re.I)
        columns = []
        for cell in heads[1:]:
            p = parameter(cell)
            date = re.search(r'\d{2}\.\d{2}\.\d{4}\s+\d{2}:\d{2}(?::\d{2})?', clean(cell))
            units = re.split(r'<br\s*/?>', cell, flags=re.I)
            columns.append((p, a.iso(date.group()) if date else None, clean(units[-1])))
        for row in rows[1:]:
            cells = re.findall(r'<td\b[^>]*>(.*?)</td>', row, re.S | re.I)
            if not cells:
                continue
            label = clean(cells[0]).lower()
            field = ('value' if 'derni' in label else 'mean24h' if 'moyenne' in label
                     else 'max24h' if 'maximum' in label else 'min24h' if 'minimum' in label else None)
            if not field:
                continue
            for (p, time, original_unit), cell in zip(columns, cells[1:]):
                number = re.match(r'\s*([-+]?\d+(?:[.,]\d+)?)', clean(cell))
                value = a.num(number.group(1)) if number else None
                if p == 'Q':
                    factor = flow_factor(original_unit)
                    value = value * factor if value is not None and factor is not None else None
                if p and value is not None:
                    result.setdefault(p, {'time': time, 'unit': UNITS[p], 'sourceUnit': original_unit})[field] = value
    return result


def chart_samples(page, a):
    """Invert the affine chart coordinates, never image/OCR-derived values."""
    result = {}
    now = dt.datetime.now(dt.timezone.utc).timestamp() + 86400
    for match in re.finditer(r'\.parameters\s*=\s*JSON\.parse\(("(?:\\.|[^"\\])*")\)', page):
        try:
            plot = json.loads(json.loads(match.group(1)))
        except (ValueError, TypeError):
            continue
        options = plot.get('options', {})
        by_color = {}
        for side in ('left', 'right'):
            p = parameter(options.get('title_' + side, ''))
            if p:
                by_color[str(options.get('title_' + side + '_color', '')).lower()] = (p, options.get('title_' + side, ''))
        for layer in plot.get('layers', []):
            if layer.get('type') != 'line' or 'x_offset' not in layer or 'y_offset' not in layer:
                continue
            axis = by_color.get(str(layer.get('color', '')).lower())
            if not axis:
                continue
            p, native_unit = axis
            factor = flow_factor(native_unit) if p == 'Q' else 1.0
            if factor is None:
                continue
            for point in layer.get('values', []):
                try:
                    t = float(layer['x_offset']) + float(point['x']) * float(layer['x_span'])
                    v = a.num((float(layer['y_offset']) + float(point['y']) * float(layer['y_span'])) * factor)
                    if 0 < t <= now and v is not None and (p != 'Q' or v >= 0):
                        result.setdefault(p, []).append({'time': a.iso(t), 'value': v})
                except (ValueError, TypeError, KeyError, OverflowError):
                    continue
    return {p: sorted({x['time']: x for x in points}.values(), key=lambda x: x['time'])
            for p, points in result.items()}


def archive_media(page):
    result = {}
    for select in re.findall(r'<select\b[^>]*name=[\"\']media[\"\'][^>]*>(.*?)</select>', page, re.S | re.I):
        for value, label in re.findall(r'<option\b[^>]*value=[\"\']([^\"\']+)[\"\'][^>]*>(.*?)</option>', select, re.S | re.I):
            p = parameter(label)
            if p in ('Q', 'T'):
                result[p] = value
    return result


def csv_archive(body, a):
    """Validated interval ends are assigned to the preceding local calendar day."""
    text = body.decode('utf-8-sig', 'replace') if isinstance(body, bytes) else body
    rows = []
    factor = 1.0
    now = dt.datetime.now(dt.timezone.utc) + dt.timedelta(days=1)
    for fields in csv.reader(io.StringIO(text), delimiter=';'):
        if len(fields) < 2:
            continue
        if fields[0] == 'ISO Date':
            if parameter(fields[-1]) == 'Q':
                declared = re.search(r'\[([^\]]+)\]', fields[-1])
                # Some older exports omit the unit; pass it from the station form.
                if declared and declared.group(1):
                    factor = flow_factor(declared.group(1))
                    if factor is None:
                        raise ValueError('Unknown native discharge unit: ' + declared.group(1))
            continue
        if not re.match(r'^\d{4}-\d{2}-\d{2}T', fields[0]):
            continue
        value = a.num(fields[-1])
        if value is not None:
            value *= factor
        if value is None:
            continue
        try:
            end = dt.datetime.fromisoformat(fields[0])
            if end.tzinfo is None:
                end = end.replace(tzinfo=TZ)
            if not dt.datetime(1971, 1, 1, tzinfo=TZ) <= end <= now:
                continue
            day = (end.astimezone(TZ) - dt.timedelta(seconds=1)).date().isoformat()
            rows.append({'date': day, 'value': value})
        except ValueError:
            continue
    return list({r['date']: r for r in rows}.values())


def monthly_archive(rows, a):
    groups = {}
    for row in rows:
        y, m = int(row['date'][:4]), int(row['date'][5:7])
        groups.setdefault((y, m), []).append(row['value'])
    result = []
    for (y, m), values in sorted(groups.items()):
        if len(values) >= math.ceil(calendar.monthrange(y, m)[1] * .8):
            result.append({'date': f'{y:04}-{m:02}-15', 'value': sum(values) / len(values)})
    return result


def report(a, identity, cantons, url, **extra):
    r = a.source(identity, cantons, url)
    r.update(extra)
    return r


def vh_collect(ctx, a, code, base):
    out = empty()
    source_id = 'VH-' + code
    r = report(a, source_id, [code], base, stationCount=0,
               currentScope='Öffentliche Oberflächenwasserkarten, Originalkoordinaten, aktuelle Tabellen und numerische Diagrammreihen.',
               quality='Aktuelle Werte provisorisch; Archivexport ausschließlich validierte Daten.',
               archiveStatus='not_requested', failures=[])
    out['sources'].append(r)
    page = ctx.txt(base + 'index.php?ck3_page_reloaded=1')
    catalog = map_stations(page)
    if not catalog:
        raise ValueError(code + ': No surface-water features in public VH index')
    details = {}

    def detail(item):
        sid, meta = item
        url = base + 'station_view.php?' + urlencode({'measurement_set_id': sid, 'duration': 40, 'ck3_page_reloaded': 1})
        return sid, meta, url, ctx.txt(url)

    with futures.ThreadPoolExecutor(max_workers=4) as pool:
        pending = {pool.submit(detail, item): item[0] for item in catalog.items()}
        for f in futures.as_completed(pending):
            try:
                sid, meta, url, doc = f.result()
                details[sid] = (url, doc)
            except Exception as e:
                sid = pending[f]
                meta = catalog[sid]
                url = base + 'station_view.php?measurement_set_id=' + sid
                doc = ''
                r['failures'].append({'station': sid, 'stage': 'current', 'error': str(e)[:240]})
            key = code + '-' + sid
            s = a.station(key, meta['name'], meta['name'].split(',')[0], meta['longitude'], meta['latitude'], source_id,
                          sourceUrl=url, portalCanton=code, providerStationId=sid,
                          coordinateSource='Original WGS84-Koordinaten der öffentlichen VH-Karte',
                          observationQuality='provisional')
            canonical = re.search(r'hydrodaten\.admin\.ch/(?:[^\"\'<>\s]*?/)?(\d{4})(?:[^\d]|$)', html.unescape(doc))
            if canonical:
                s['canonicalKey'] = canonical.group(1)
            if re.search(r'\blac\b|léman', meta['name'], re.I):
                s['kind'] = 'lake'
            for param, value in current_rows(doc, a).items():
                if 'value' in value:
                    a.assign(s, param, value['value'], value['time'], value['unit'],
                             **{k: v for k, v in value.items() if k in ('min24h', 'mean24h', 'max24h')},
                             quality='provisional', sourceUrl=url, sourceUnit=value.get('sourceUnit'),
                             datum='mean_sea_level' if 's.m.' in value.get('sourceUnit', '') else None)
                    if param == 'Q':
                        s['dischargeSourceUnit'] = value.get('sourceUnit')
                        s['dischargeConversionFactor'] = flow_factor(value.get('sourceUnit', ''))
            series = chart_samples(doc, a)
            if series:
                target_key = s.get('canonicalKey', key)
                out['series'][target_key] = {'key': target_key, 'source': source_id, 'sourceUrl': url,
                    'retrievedAt': a.stamp(), 'quality': 'provisional',
                    'method': 'Original numerical plot arrays transformed by their declared affine axes.',
                    'traces': [a.trace(p, points) for p, points in sorted(series.items())]}
            if s.get('value') is not None:
                s['status'] = 'no_thresholds'
            if s.get('level'):
                s['waterLevel'] = s['level']['value']
            s['discharge'] = s.get('value')
            out['stations'].append(s)
    r['stationCount'] = len(out['stations'])
    r['observations'] = {p: sum(bool(s.get(p)) if p != 'Q' else s.get('value') is not None for s in out['stations'])
                         for p in ('Q', 'temperature', 'level')}
    if getattr(ctx.args, 'archives', False):
        # The backend overflows negative Unix timestamps (1900 becomes 2037).
        # 1971 avoids the local-time offset around Unix epoch zero.
        start = max(1971, getattr(ctx.args, 'history_start', 1900))
        end = dt.datetime.now(TZ).date() + dt.timedelta(days=1)
        work = []
        for s in out['stations']:
            sid = s['providerStationId']
            if sid not in details or s.get('canonicalKey'):
                continue  # Original federal archive is imported by the BAFU provider.
            for p, media in archive_media(details[sid][1]).items():
                # Daily exports are small (about 20,000 rows for 1971–2026);
                # cap each request at 60 years, never request full 5-minute archives.
                for y in range(start, end.year + 1, 60):
                    last = min(dt.date(y + 60, 1, 1), end)
                    params = {'year_start': y, 'month_start': 1, 'day_start': 1,
                              'year_end': last.year, 'month_end': last.month, 'day_end': last.day,
                              'media': media, 'interval_duration': 86400,
                              'operation': 'export_data_analyzed', 'measurement_set_id': sid, 'export': 'Exporter'}
                    work.append((s['key'], p, base + 'export_data.php?' + urlencode(params)))
        grouped, count, archive_urls = {}, 0, {}
        def archive(job):
            key, p, url = job
            return key, p, url, csv_archive(ctx.get(url, refresh=False), a)
        with futures.ThreadPoolExecutor(max_workers=3) as pool:
            jobs = {pool.submit(archive, job): job for job in work}
            for f in futures.as_completed(jobs):
                try:
                    key, p, url, rows = f.result()
                    grouped.setdefault((key, p), []).extend(rows)
                    archive_urls.setdefault((key, p), []).append(url)
                    count += len(rows)
                except Exception as e:
                    job = jobs[f]
                    r['failures'].append({'station': job[0], 'parameter': job[1], 'stage': 'archive', 'url': job[2], 'error': str(e)[:240]})
        for (key, p), rows in grouped.items():
            rows = list({x['date']: x for x in rows}.values())
            ref = a.monthly_reference(monthly_archive(rows, a), key, source_id, base, p)
            if ref:
                ref.update(quality='validated', dailyRecordCount=len(rows), archiveSourceUrls=archive_urls.get((key, p), []),
                           notes='Validierter täglicher VH-Export. Zeitstempel bezeichnet Intervallende; Zuordnung zum vorherigen lokalen Tag. Jahresmonatsmittel nur bei mindestens 80 % gültigen Tagen; gleiche Gewichtung der Jahresmonate.')
                out['temperatureReferences' if p == 'T' else 'references'][key] = ref
        r.update(archiveStatus='validated_daily_exports', archiveRecordCount=count,
                 archiveScope=f'Validierte Tageswerte Q/T von {start}-01-01 bis {end.isoformat()}, sofern im öffentlichen Export vorhanden; Bundesstationen aus der BAFU-Quelle. Keine hochfrequenten Vollarchive.',
                 referenceCount=len(out['references']), temperatureReferenceCount=len(out['temperatureReferences']))
    r['status'] = 'partial' if r['failures'] else 'ok'
    return out


def get_oasi(ctx, url, archival=False):
    try:
        return ctx.js(url, refresh=False if archival else None)
    except (ValueError, json.JSONDecodeError):
        # Old request-header variants produced a cached OASI HTML error page.
        return ctx.js(url, refresh=True)


def oasi_points(location, a, final_only=False):
    result = []
    for row in location.get('data', []):
        date = a.iso(row.get('date'))
        if not date or date > a.iso(dt.datetime.now(dt.timezone.utc) + dt.timedelta(days=1)):
            continue
        for v in row.get('values', []):
            value = a.num(v.get('value'))
            if value is None or not v.get('num', 0):
                continue
            if final_only and str(v.get('temporary')) != '0':
                continue
            result.append({'time': date, 'value': value, 'quality': 'provisional' if v.get('temporary') else 'final', 'sampleCount': v.get('num')})
            break
    return sorted(result, key=lambda x: x['time'])


def oasi_collect(ctx, a):
    out = empty()
    url = 'https://www.oasi.ti.ch/web/dati/idrologia-fiumi.html'
    r = report(a, 'OASI-TI', ['TI'], url, failures=[], archiveStatus='not_requested',
               quality='OASI temporary=1 provisorisch, temporary=0 definitiv; fehlende Werte num=0 verworfen.',
               currentScope='Öffentliche OASI REST-Daten für Q, T und Seepegel; Original-LV95-Koordinaten.')
    out['sources'].append(r)
    catalogs, stations = {}, {}
    for param in ('q', 't', 'wl'):
        try:
            data = get_oasi(ctx, OASI + 'locations?' + urlencode({'domain': 'surfacewater', 'parameter': param, 'directions': 'true'}))
            if isinstance(data, dict):
                data = data.get('locations', [])
            catalogs[param] = [x for x in data if isinstance(x, dict) and x.get('code')]
            for loc in catalogs[param]:
                coord = loc.get('coordinates') or {}
                if a.num(coord.get('x')) is None or a.num(coord.get('y')) is None:
                    continue
                code = loc['code']
                if code not in stations:
                    lon, lat = a.lv95(coord['x'], coord['y'])
                    name = loc.get('name') or code
                    s = a.station('TI-' + code, name, name.split(' - ')[0], lon, lat, 'OASI-TI',
                                  sourceUrl=url, providerStationId=code, owner=loc.get('owner'), portalCanton='TI',
                                  coordinateSource='OASI locations.coordinates LV95', easting=coord['x'], northing=coord['y'])
                    federal = re.fullmatch(r'water_LH(\d{4})', code)
                    if federal:
                        s['canonicalKey'] = federal.group(1)
                    if 'lago' in name.lower() or 'lac ' in name.lower() or param == 'wl':
                        s['kind'] = 'lake'
                    stations[code] = s
        except Exception as e:
            r['failures'].append({'stage': 'catalog', 'parameter': param, 'error': str(e)[:240]})
    param_map = {'q': 'Q', 't': 'T', 'wl': 'H'}
    tasks = []
    for param, locations in catalogs.items():
        codes = sorted({x['code'] for x in locations if x['code'] in stations})
        for i in range(0, len(codes), 7):
            batch = codes[i:i + 7]
            tasks.append((param, batch, OASI + 'measure?' + urlencode({'domain': 'surfacewater', 'resolution': 'h', 'parameter': param, 'locations': ','.join(batch)})))
    def request(task, archival=False):
        param, codes, endpoint = task
        return param, codes, endpoint, get_oasi(ctx, endpoint, archival)
    traces = {}
    with futures.ThreadPoolExecutor(max_workers=3) as pool:
        pending = {pool.submit(request, task): task for task in tasks}
        for f in futures.as_completed(pending):
            try:
                param, codes, endpoint, data = f.result()
                if not isinstance(data, dict) or 'locations' not in data:
                    raise ValueError('OASI measurement response lacks locations')
                for location in data.get('locations', []):
                    s = stations.get(location.get('code'))
                    if not s:
                        continue
                    points = oasi_points(location, a)
                    p = param_map[param]
                    if points:
                        latest = points[-1]
                        a.assign(s, p, latest['value'], latest['time'], UNITS[p], quality=latest['quality'], sourceUrl=endpoint)
                        traces.setdefault(s.get('canonicalKey', s['key']), {})[p] = points
                        if p == 'Q':
                            s.update(status='no_thresholds', discharge=latest['value'])
                        elif p == 'H':
                            s['waterLevel'] = latest['value']
            except Exception as e:
                task = pending[f]
                r['failures'].append({'stage': 'current', 'parameter': task[0], 'stations': task[1], 'error': str(e)[:240]})
    for key, by_param in traces.items():
        out['series'][key] = {'key': key, 'source': 'OASI-TI', 'sourceUrl': url, 'retrievedAt': a.stamp(),
                              'traces': [a.trace(p, points) for p, points in sorted(by_param.items())]}
    if getattr(ctx.args, 'archives', False):
        start = max(1971, getattr(ctx.args, 'history_start', 1900))
        end = dt.datetime.now(TZ).date() + dt.timedelta(days=1)
        archival_tasks = []
        for param in ('q', 't'):
            codes = sorted({x['code'] for x in catalogs.get(param, []) if x['code'] in stations and not stations[x['code']].get('canonicalKey')})
            for i in range(0, len(codes), 7):
                batch = codes[i:i + 7]
                for y in range(start, end.year + 1, 5):
                    last = min(dt.date(y + 5, 1, 1), end)
                    endpoint = OASI + 'measure?' + urlencode({'domain': 'surfacewater', 'resolution': 'm', 'parameter': param, 'locations': ','.join(batch), 'from': f'{y}-01-01', 'to': last.isoformat()})
                    archival_tasks.append((param, batch, endpoint))
        archive, all_count, final_count, archive_urls = {}, 0, 0, {}
        with futures.ThreadPoolExecutor(max_workers=3) as pool:
            pending = {pool.submit(request, task, True): task for task in archival_tasks}
            for f in futures.as_completed(pending):
                try:
                    param, codes, endpoint, data = f.result()
                    if not isinstance(data, dict) or 'locations' not in data:
                        raise ValueError('OASI archive response lacks locations')
                    for location in data.get('locations', []):
                        s = stations.get(location.get('code'))
                        if not s:
                            continue
                        raw = oasi_points(location, a)
                        final = oasi_points(location, a, True)
                        all_count += len(raw)
                        final_count += len(final)
                        archive.setdefault((s['key'], param_map[param]), []).extend(final)
                        if raw:
                            archive_urls.setdefault((s['key'], param_map[param]), []).append(endpoint)
                except Exception as e:
                    task = pending[f]
                    r['failures'].append({'stage': 'archive', 'parameter': task[0], 'stations': task[1], 'url': task[2], 'error': str(e)[:240]})
        for (key, p), points in archive.items():
            points = list({x['time']: x for x in points}.values())
            ref = a.monthly_reference(points, key, 'OASI-TI', url, p)
            if ref:
                ref.update(quality='final', archiveSourceUrls=archive_urls.get((key, p), []), notes='OASI Monatsaggregate aus der öffentlichen REST-Schnittstelle; ausschließlich num>0 und temporary=0. Gleiche Gewichtung verfügbarer Jahresmonate. Bundesstationen separat aus BAFU.')
                out['temperatureReferences' if p == 'T' else 'references'][key] = ref
        r.update(archiveStatus='monthly_aggregates_final_flag', archiveRecordCount=all_count, finalArchiveRecordCount=final_count,
                 archiveScope=f'Öffentliche Monatsaggregate Q/T in Fünfjahresfenstern {start}-01-01 bis {end.isoformat()}; nur definitive Werte für Referenzen. Keine hochfrequenten Vollarchive; BAFU-Stationen separat.',
                 referenceCount=len(out['references']), temperatureReferenceCount=len(out['temperatureReferences']))
    out['stations'] = list(stations.values())
    r.update(stationCount=len(stations), status='partial' if r['failures'] else 'ok',
             observations={p: sum(bool(s.get(p)) if p != 'Q' else s.get('value') is not None for s in stations.values()) for p in ('Q', 'temperature', 'level')})
    return out


def collect(ctx, a):
    out = empty()
    for code, base in VH.items():
        try:
            part = vh_collect(ctx, a, code, base)
        except Exception as e:
            part = empty()
            part['sources'].append(report(a, 'VH-' + code, [code], base, status='failed', message=str(e)[:500]))
        for name in ('stations', 'sources'):
            out[name].extend(part[name])
        for name in ('references', 'temperatureReferences', 'series'):
            out[name].update(part[name])
        print('Romandie ' + code + ': ' + str(len(part['stations'])) + ' stations', flush=True)
        # Preserve a recoverable group even if a later source fails.
        a.atomic(a.CACHE / 'groups' / 'romandie.json', out)
    try:
        part = oasi_collect(ctx, a)
    except Exception as e:
        part = empty()
        part['sources'].append(report(a, 'OASI-TI', ['TI'], 'https://www.oasi.ti.ch/web/dati/idrologia-fiumi.html', status='failed', message=str(e)[:500]))
    for name in ('stations', 'sources'):
        out[name].extend(part[name])
    for name in ('references', 'temperatureReferences', 'series'):
        out[name].update(part[name])
    # FR's public portal was checked during source discovery but loops redirects.
    # Keep this gap explicit; never generate placeholder station coordinates.
    out['sources'].append(report(a, 'FR-Hydrique', ['FR'], 'https://fribourg.hydrique.ch/', status='blocked',
        message='Öffentlicher Hydrique-Endpunkt bei Quellenprüfung in Weiterleitungsschleife; keine verwertbaren numerischen Antworten importiert.',
        archiveStatus='unavailable', stationCount=0))
    a.atomic(a.CACHE / 'groups' / 'romandie.json', out)
    print('Romandie TI: ' + str(len(part['stations'])) + ' stations', flush=True)
    return out
