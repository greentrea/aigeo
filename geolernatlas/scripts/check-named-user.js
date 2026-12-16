/* Test the actual catalogue functions in a local VM, without a browser or network. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const full = JSON.parse(read('catalogue.json'));
const assessment = JSON.parse(read('named-user-requirements.json'));
for (const x of full.lessons) x.namedUser = assessment.resources[x.id];
const expected = new Map(full.lessons.map(x => [x.id, x.namedUser.requirement]));
const allowed = ['required', 'not-required', 'optional', 'teacher-only', 'unknown'];
assert.equal(expected.size, 716);
assert.equal(expected.get('ch-1'), 'required');
assert.equal(expected.get('co-huila-map'), 'required');
assert.equal(expected.get('na-geo-earth-1'), 'not-required');
assert.equal(expected.get('uk-followup-d7144588'), 'optional');
assert.equal(expected.get('ch-16'), 'teacher-only');
assert.equal(expected.get('ch-2'), 'unknown');
for (const state of expected.values()) assert(allowed.includes(state));

const elements = new Map(), events = new Map(), storage = new Map();
const el = selector => {
  if (!elements.has(selector)) elements.set(selector, {
    innerHTML: '', textContent: '', value: selector === '#sort' ? 'recommended' : '',
    style: {}, dataset: {}, disabled: false, open: false,
    classList: {toggle(){},add(){},remove(){},contains(){return false;}},
    setAttribute(){},addEventListener(){},querySelectorAll(){return [];},
    click(){},showModal(){this.open = true;},close(){this.open = false;},
  });
  return elements.get(selector);
};
let lastBlob;
class LocalURL extends URL {
  static createObjectURL(blob) {lastBlob = blob;return 'blob:test';}
  static revokeObjectURL() {}
}
const context = {
  console, URL: LocalURL, URLSearchParams, Blob, setTimeout: () => 0, clearTimeout(){},
  location: new LocalURL('http://catalogue.test/?view=list&lang=en'),
  document: {
    querySelector: el,querySelectorAll(){return [];},
    createElement: () => el('created-link'),documentElement: {},body: el('body'),
    addEventListener(type, cb) {events.set(type, cb);},
  },
  localStorage: {getItem: key => storage.get(key) ?? null,setItem: (key, value) => storage.set(key, value)},
  fetch: async url => ({ok:true,json:async()=>JSON.parse(read(url.split('?')[0]))}),
  navigator: {},
};
context.history = {replaceState(_state, _title, url){context.location = new LocalURL(url);}};
context.window = context;
vm.createContext(context);
vm.runInContext(read('data.js'), context);
vm.runInContext(read('named-user-data.js'), context);
vm.runInContext(read('ui.js'), context);
let source = read('app.js');
const marker = "await setLanguage(params.get('lang')";
assert(source.includes(marker));
source = source.replace(marker, 'window.__test={filters,filtered,render,route,setLanguage,card,mini,detail,pickResource,compare,download,reset,byId,comparison};' + marker);

(async()=>{
  await vm.runInContext(source, context);
  const a = context.__test;
  const compact = context.ATLAS_DATA.lessons;
  assert.equal(compact.length, 716);
  for (const x of compact) {
    assert.deepEqual(JSON.parse(JSON.stringify(x.namedUser)), full.lessons.find(y => y.id === x.id).namedUser);
    assert(x.namedUser.sources.length >= 2);
    assert(context.ATLAS_UI.en[x.namedUser.noteKey]);
  }
  for (const state of [...allowed, 'without-student']) {
    a.filters.namedUser = state;
    const ids = new Set(a.filtered().map(x => x.id));
    const target = new Set([...expected].filter(([, value]) => value === state ||
      state === 'without-student' && ['not-required','optional','teacher-only'].includes(value)).map(([id]) => id));
    assert.deepEqual(ids, target);
    a.render();a.route();
    assert.equal(context.location.searchParams.get('namedUser'), state);
    assert(el('#main-filters').innerHTML.includes('data-filter="namedUser"'));
    for (const x of a.filtered()) {
      assert(a.card(x).includes('account-' + x.namedUser.requirement));
      assert(a.mini(x).includes('account-' + x.namedUser.requirement));
    }
    a.download('json');
    const rows = JSON.parse(await lastBlob.text());
    assert.equal(rows.length, target.size);
    for (const x of rows) {
      assert.equal(x.namedUserRequirement, expected.get(x.id));
      assert(x.namedUserLabel && x.namedUserNote && x.namedUserSources);
    }
    console.log('Filter, list/globe templates, JSON export:', state, ids.size);
  }
  a.filters.namedUser = 'required';
  a.download('csv');
  const csv = await lastBlob.text();
  assert(csv.split('\r\n')[0].includes('namedUserRequirement;namedUserLabel;namedUserNote;namedUserBasis'));
  assert.equal(csv.split('\r\n').length - 1, [...expected.values()].filter(x => x === 'required').length);
  for (const [lang, word] of [['de','Erforderlich'],['en','Required'],['fr','Requis'],['it','Necessario']]) {
    await a.setLanguage(lang);
    assert.equal(a.filters.namedUser,'required');
    const html = a.card(a.byId.get('ch-1'));
    assert(html.includes('Named User:</span> ' + word));
    assert(!html.includes('namedUserRequired'));
    a.detail(a.byId.get('ch-1'));
    assert(el('#detail-content').innerHTML.includes('account-block'));
    assert(el('#detail-content').innerHTML.includes(word));
  }
  a.comparison.add('ch-1');a.comparison.add('na-geo-earth-1');a.compare();
  assert(el('#compare-content').innerHTML.includes('<th scope="row">Named User</th>'));
  a.pickResource('uk-followup-d7144588');
  assert(el('#map-popup').innerHTML.includes('account-optional'));
  a.filters.topic = 'Naturgefahren';
  assert(a.filtered().length > 0);
  assert(a.filtered().length < [...expected.values()].filter(x => x === 'required').length);
  assert(a.filtered().every(x => x.namedUser.requirement === 'required' && x.topics.includes('Naturgefahren')));
  a.filters.q = 'unmatchabletextwithzeroresults10185';
  assert.equal(a.filtered().length,0);
  a.reset();
  assert.equal(a.filtered().length,716);
  assert.equal(context.location.searchParams.has('namedUser'),false);
  const change = events.get('change');
  change({target:{dataset:{filter:'namedUser'},value:'unknown',type:'select-one'}});
  assert.equal(a.filtered().length, [...expected.values()].filter(x => x === 'unknown').length);
  assert.equal(context.location.searchParams.get('namedUser'),'unknown');
  console.log('All four languages, details, popup, comparison, CSV, combined filters, reset and change events passed.');
})().catch(error=>{console.error(error);process.exitCode=1;});
