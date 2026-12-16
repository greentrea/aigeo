#!/usr/bin/env python3
"""Generate separate account metadata for the deployed catalogue.

Run after any upstream catalogue rebuild. No network calls or classroom submissions.
Unconfirmed workflows remain unknown; a publicly visible lesson is not, by itself,
evidence that its exercises can be completed anonymously.
"""
import collections
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REVIEWED = '2026-12-16'
SOURCES = {
    'accounts': 'https://doc.esri.com/en/arcgis-online/latest/reference/faq.html',
    'viewing': 'https://doc.esri.com/en/arcgis-online/latest/get-started/view-maps-mv.html',
    'mapmaker': 'https://www.esri.com/en-us/industries/k-12-education/mapmaker',
    'survey': 'https://doc.esri.com/en/arcgis-survey123/latest/get-started/faqgeneral.html',
}
TEACHER_SETUP = {'ch-16', 'ch-19', 'dk-4', 'dk-15', 'fi-1', 'fi-2', 'fi-3'}
PUBLIC_FIELDWORK = {
    'uk-followup-d7144588', 'uk-followup-ac3c92a8', 'uk-followup-94cd2ce9',
    'uk-followup-59f74dcc', 'uk-followup-c7b00d37', 'uk-followup-2751b3fa',
    'uk-followup-a37c94e1',
}


def annotate(x):
    status, note, basis, docs = 'unknown', 'namedUserNoteUnknown', 'unconfirmed', ['accounts']
    facts = ' '.join(x.get('verifiedFacts', []))
    if x['id'] in TEACHER_SETUP:
        status, note, basis = 'teacher-only', 'namedUserNoteTeacher', 'workflow-inference'
    elif x['id'] in PUBLIC_FIELDWORK:
        status, note, basis, docs = 'optional', 'namedUserNoteSurvey', 'documented-public-workflow', ['survey']
    elif 'National Geographic MapMaker' in x.get('tools', []):
        status, note, basis, docs = 'optional', 'namedUserNoteMapMaker', 'official-product-documentation', ['mapmaker']
    elif 'ArcGIS-Organisationskonto' in facts:
        status, note, basis = 'required', 'namedUserNoteExplicit', 'documented-lesson-requirement'
    elif x.get('login', {}).get('state') == 'yes':
        status, note, basis = 'required', 'namedUserNoteRequired', 'existing-catalogue-evidence'
    elif x.get('login', {}).get('state') == 'no':
        status, note, basis, docs = 'not-required', 'namedUserNoteNo', 'existing-catalogue-evidence', ['viewing']
    elif (x.get('type') == 'Kartenexploration'
          and 'öffentlich' in facts.lower()
          and x.get('availability', {}).get('state') == 'reachable'):
        status, note, basis, docs = 'not-required', 'namedUserNotePublicMap', 'public-exploration-inference', ['viewing']
    urls = list(dict.fromkeys([x['url'], x.get('sourceUrl', x['url'])] + [SOURCES[k] for k in docs]))
    return {
        'requirement': status, 'noteKey': note, 'basis': basis,
        'scope': 'teacher-workflow' if status == 'teacher-only' else 'core-activity',
        'assessedAt': REVIEWED, 'lessonEvidenceCheckedAt': x.get('checkedAt'),
        'sources': urls,
    }


def main():
    full_path, compact_path = ROOT / 'catalogue.json', ROOT / 'data.js'
    full = json.loads(full_path.read_text())
    raw = compact_path.read_text().strip()
    compact = json.loads(raw.removeprefix('window.ATLAS_DATA = ').removesuffix(';'))
    entries = {x['id']: annotate(x) for x in full['lessons']}
    assert set(entries) == {x['id'] for x in compact['lessons']}
    counts = dict(collections.Counter(x['requirement'] for x in entries.values()))
    summary = {
        'assessedAt': REVIEWED, 'total': len(entries), 'counts': counts,
        'definition': 'Named User means an ArcGIS organizational (school) account. '
                      'The assessed core activity is distinct from reading its public instructions. '
                      'Optional activities can start without student sign-in. '
                      'Unconfirmed requirements are retained as unknown.',
        'method': 'Existing lesson evidence plus current official documentation; '
                  'editorial inferences are identified per resource. '
                  'This is not a new sign-in or end-to-end execution test of all lessons.',
        'sources': SOURCES,
    }
    payload = {'meta': summary, 'resources': entries}
    (ROOT / 'named-user-requirements.json').write_text(
        json.dumps(payload, ensure_ascii=False, indent=2) + '\n')
    serialized = json.dumps(payload, ensure_ascii=False, separators=(',', ':'))
    (ROOT / 'named-user-data.js').write_text(
        '(function(){const assessment=' + serialized +
        ';const data=window.ATLAS_DATA;if(!data)return;for(const x of data.lessons){'
        'if(assessment.resources[x.id])x.namedUser=assessment.resources[x.id];}'
        'data.meta.namedUserAssessment=assessment.meta;})();\n')
    print(json.dumps(summary, ensure_ascii=False))


if __name__ == '__main__':
    main()
