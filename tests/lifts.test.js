// node tests/lifts.test.js
const assert = require('assert');
const L = require('../lifts.js');

const w = [
  ['125', 125], ['125 lbs', 125], ['125lb', 125], [' 42.5 ', 42.5],
  ['100/90', 100], ['100 / 90 / 80', 100], ['100/90lbs', 100],
  ['2x 45 1x 35 per side', 250], ['2x45 1x35 per side', 250],
  ['per side 2x45 1x35', 250], ['2 x 45, 1 x 35 lbs per side', 250],
  ['1x35 2x45 each side', 250], ['45 per side', 90], ['2x45 + 1x10 per side', 200],
  ['2x45 per side + bar', 180], ['2x45 per side machine', 180], ['4x2.5 per side', 20],
  ['*red*125*red*', 125],
  ['2x45 + 1x10/25 per side', 200], ['1x45 + 1x20 per side', 130], ['85 or 80', 80], ['47.5? after 42.5', 42.5], ['47.5 (one above 50)', 47.5], ['50 or above 42.5', 42.5], ['2x45', null],
  ['heavy', null],
  ['per side: 2x 45', 180], ['per side: 2x 45 1x 10', 200], ['per side: 1x 45 1x 35', 160],
  ['45 per side 3x8', null], ['3x10 per side', null], ['45 each side 2 sides', null], ['2 sides', null],
  ['2x45 side', null], ['5x45 per side', null], ['2x45 45 per side', null], ['', null], [null, null], ['per side', null],
];
for (const [inp, out] of w) assert.strictEqual(L.parseWeight(inp), out, 'parseWeight(' + JSON.stringify(inp) + ')');

assert.strictEqual(L.liftKey('Incline Dumbbell Press'), L.liftKey('Dumbbell Incline Bench Press'));
assert.strictEqual(L.liftKey('  incline   dumbbell PRESS '), 'incline dumbbell press');
assert.notStrictEqual(L.liftKey('Other Incline Dumbbell Press'), L.liftKey('Incline Dumbbell Press'));

assert.strictEqual(L.repsDone({ currentReps: '8', actualReps: '7-6-6' }), '7-6-6');
assert.strictEqual(L.repsDone({ currentReps: '8', actualReps: '' }), '8');
assert.strictEqual(L.repsDone({}), '');

// snapshotDay: done only, fallback to all
const day = [
  { name: 'Bench', currentWeight: '135', currentReps: '8', done: true },
  { name: 'Fly', currentWeight: '30', currentReps: '12', done: false },
  { name: '', currentWeight: '1', done: true },
];
assert.deepStrictEqual(L.snapshotDay(day, 'upperA').map(r => r.name), ['Bench']);
assert.deepStrictEqual(L.snapshotDay(day.map(e => ({ ...e, done: false })), 'upperA').map(r => r.name), ['Bench', 'Fly']);
assert.strictEqual(L.snapshotDay(day, 'upperA')[0].weight, 135);
assert.deepStrictEqual(L.snapshotDay(undefined, 'upperA'), []);
// alternatives: only the tapped one; legacy group (no didThis) keeps both
const alt = [
  { name: 'Leg Press', currentWeight: '300', done: true, altGroup: 'g', didThis: false },
  { name: 'Hack Squat', currentWeight: '200', done: true, altGroup: 'g', didThis: true },
  { name: 'Curl', currentWeight: '90', done: true },
];
assert.deepStrictEqual(L.snapshotDay(alt, 'lowerA').map(r => r.name), ['Hack Squat', 'Curl']);
assert.deepStrictEqual(L.snapshotDay(alt.map(e => ({ ...e, didThis: undefined })), 'lowerA').map(r => r.name), ['Leg Press', 'Hack Squat', 'Curl']);

// readExport
const exp = { workoutData: {
  upperA: [
    { name: 'Incline Dumbbell Press', currentWeight: '60', currentReps: '10', actualReps: '9-8-8', syncGroup: 's1' },
    { name: 'Row', currentWeight: '2x45 + 1x10/25 per side', currentReps: '8' },
    { name: 'Empty', currentWeight: '', currentReps: '' },
  ],
  upperB: [
    { name: 'Dumbbell Incline Bench Press', currentWeight: '60', currentReps: '10', actualReps: '9-8-8', syncGroup: 's1' },
    { name: 'Row', currentWeight: '100', currentReps: '8' },
  ],
  lowerA: [], lowerB: [] }, workoutHistory: [] };
const p = L.readExport('workout-data-2026-10-05.json', exp);
assert.strictEqual(p.date, '2026-10-05');
assert.strictEqual(p.rows.length, 3, 'synced dup collapsed, empty skipped, different Row kept');
assert.strictEqual(p.review.length, 0);
assert.strictEqual(p.rows[1].weight, 200);

// fixPerSideWeights: old one-side numbers doubled once, everything else left alone
const oldHist = [{ exercises: [
  { weightRaw: 'per side: 2x 45 1x 10', weight: 100 },
  { weightRaw: '180', weight: 180 },
  { weightRaw: '2x45 + 1x10/25 per side', weight: 120, weightFixed: '120' },
  { weightRaw: '45 per side', weight: null } ] }, { workout: 'upperA' }];
assert.strictEqual(L.fixPerSideWeights(oldHist), 1);
assert.deepStrictEqual(oldHist[0].exercises.map(e => e.weight), [200, 180, 120, null]);
assert.strictEqual(L.fixPerSideWeights(oldHist), 0, 'second run changes nothing');
assert.strictEqual(p.rows[0].reps, '9-8-8');
assert.throws(() => L.readExport('x.json', { foo: 1 }));
assert.strictEqual(L.exportDate('backup.json', { workoutHistory: [{ date: '2026-09-01T10:00:00Z' }, { date: '2026-09-03T10:00:00Z' }] }), '2026-09-03');
assert.throws(() => L.readExport('backup.json', { workoutData: { upperA: [] }, workoutHistory: [] }));

// mergeImports: idempotent, real entries untouched, newest first
const real = [{ date: '2026-10-07T18:00:00.000Z', workout: 'upperA' }, { date: '2026-09-29T18:00:00.000Z', workout: 'lowerA' }];
const e1 = L.importEntry('workout-data-2026-10-05.json', p);
let h = L.mergeImports(real, [e1]);
assert.strictEqual(h.length, 3);
assert.strictEqual(h[1].imported, true);
h = L.mergeImports(h, [L.importEntry('workout-data-2026-10-05.json', p)]);
assert.strictEqual(h.length, 3, 're-import replaces, no duplicate');
assert.deepStrictEqual(L.realWorkouts(h), real);
assert.strictEqual(new Date(e1.date).getDate(), 5);

// exportDate: UTC-named file shifts back to the local day of the last workout
const sunEve = new Date(2026, 9, 11, 19, 30).toISOString();   // Sun Oct 11, 7:30pm local
assert.strictEqual(L.exportDate('workout-data-2026-10-12.json', { workoutHistory: [{ date: sunEve }] }), '2026-10-11');
assert.strictEqual(L.exportDate('workout-data-2026-10-12.json', { workoutHistory: [{ date: new Date(2026, 9, 1, 10).toISOString() }] }), '2026-10-12');
assert.strictEqual(L.exportDate('workout-data-2026-10-12.json', { workoutHistory: [] }), '2026-10-12');

// progress: one line per lift across imports and real workouts
const at = (y, m, d) => new Date(y, m - 1, d, 12).toISOString();
const hist = [
  { date: at(2026, 11, 11), workout: 'upperA', exercises: [
    { name: 'Dumbbell Incline Bench Press', lift: 'incline dumbbell press', weight: 60, weightRaw: '60', reps: '8-8-7' },
    { name: 'Lat Pulldown', lift: 'lat pulldown', weight: 130, weightRaw: '130', reps: '10' },
    { name: 'Lat Pulldown', lift: 'lat pulldown', weight: 120, weightRaw: '120', reps: '12' },
    { name: 'Weird', lift: 'weird', weight: null, weightRaw: '50 or above', reps: '8' } ] },
  { date: at(2026, 11, 3), workout: 'lowerA' },
  { date: at(2026, 10, 27), imported: true, workout: null, exercises: [
    { name: 'Incline Dumbbell Press', lift: 'incline dumbbell press', weight: 55, weightRaw: '55', reps: '8' },
    { name: 'Leg Press', lift: 'leg press', weight: 125, weightRaw: '2x 45 1x 35 per side', reps: '10' } ] },
  { date: at(2026, 11, 4), workout: 'upperB', exercises: [
    { name: 'Incline Dumbbell Press', lift: 'incline dumbbell press', weight: 62.5, weightRaw: '62.5', reps: '6' } ] },
];
const prog = L.progress(hist);
assert.deepStrictEqual(prog.map(x => x.lift), ['incline dumbbell press', 'lat pulldown', 'leg press'], 'newest first, unparsed left out');
const inc = prog[0];
assert.deepStrictEqual(inc.points.map(x => [x.day, x.weight, x.imported]), [['2026-10-27', 55, true], ['2026-11-04', 62.5, false], ['2026-11-11', 60, false]]);
assert.strictEqual(inc.name, 'Dumbbell Incline Bench Press', 'the two names are one lift; the latest name shows');
assert.deepStrictEqual([inc.first, inc.last, inc.best, inc.bestDay, inc.change], [55, 60, 62.5, '2026-11-04', 5]);
assert.strictEqual(prog[1].points.length, 1, 'twice in one day keeps the heavier');
assert.strictEqual(prog[1].last, 130);
assert.strictEqual(prog[2].points[0].weightRaw, '2x 45 1x 35 per side');
assert.deepStrictEqual(L.progress([]), []);
assert.deepStrictEqual(L.progress(null), []);

// reps, groups, status and the "time to add weight" rule
assert.strictEqual(L.groupOf('Cable Rope Crunches', 'upperA'), 'core');
assert.strictEqual(L.groupOf('Leg Press', 'lowerB'), 'lower');
assert.strictEqual(L.groupOf('Mystery', ''), 'other');
assert.strictEqual(inc.status, 'slipping', '60 after a 62.5 best');
assert.strictEqual(prog[1].status, 'new');
const flat = d => ({ date: at(2026, 11, d), workout: 'upperA', exercises: [{ name: 'Row', lift: 'row', day: 'upperA', weight: 100, weightRaw: '100', reps: d === 15 ? '8-8-8' : '8-8-7', maxReps: '8' }] });
let row = L.progress([flat(1), flat(8), flat(15)])[0];
assert.deepStrictEqual([row.status, row.group, row.lastReps], ['holding', 'upper', '8-8-8']);
assert.ok(!('bump' in row), 'no add-weight hint');

// places: School and Home plans
const DAYS4 = ['upperA', 'upperB', 'lowerA', 'lowerB'];
const planOf = d => Object.fromEntries(DAYS4.map(k => [k, d[k]]));
const school = { upperA: [{ name: 'Bench', sets: '3', done: true }], upperB: [{ name: 'Row', sets: '4' }], lowerA: [], lowerB: [{ name: 'Squat', sets: '5' }], extra: 'keep' };
const schoolCopy = JSON.parse(JSON.stringify(school));
const home1 = L.switchPlace(school, 'home');
assert.deepStrictEqual(school, schoolCopy, 'input not mutated');
assert.strictEqual(home1.place, 'home');
assert.strictEqual(home1.extra, 'keep', 'other keys kept');
assert.deepStrictEqual(planOf(home1.parked), planOf(school));
assert.deepStrictEqual(DAYS4.map(d => home1[d].length), [11, 11, 9, 9]);
assert.deepStrictEqual(DAYS4.map(d => home1[d].reduce((s, e) => s + Number(e.sets), 0)), [31, 31, 26, 26]);
assert.strictEqual(home1.upperA[0].currentReps, '12');
assert.strictEqual(home1.lowerA[2].currentWeight, '250 or 220');
assert.strictEqual(home1.lowerB[7].startingSide, 'Left');
assert.deepStrictEqual(home1.upperB[9], home1.upperA[9], 'Upper B wrist curls same as Upper A');
assert.notStrictEqual(home1.upperB[9], home1.upperA[9], 'but separate objects');
assert.ok(JSON.stringify(L.HOME_PLAN).search(/[\u2013\u2014]/) === -1, 'no en or em dashes');
const homePlanCopy = JSON.stringify(L.HOME_PLAN);
home1.upperA[0].currentWeight = '110';
home1.lowerB.push({ name: 'New', sets: '1' });
assert.strictEqual(JSON.stringify(L.HOME_PLAN), homePlanCopy, 'HOME_PLAN untouched by edits to a copy');
const back = L.switchPlace(home1, 'school');
assert.strictEqual(back.place, 'school');
assert.deepStrictEqual(planOf(back), planOf(school), 'school -> home -> school gives the school plan back');
assert.strictEqual(back.extra, 'keep');
const home2 = L.switchPlace(back, 'home');
assert.strictEqual(home2.upperA[0].currentWeight, '110', 'home edit survives a round trip');
assert.strictEqual(home2.lowerB.length, 10);
assert.strictEqual(L.switchPlace(home2, 'home'), home2, 'switching to the active place is a no-op');
assert.strictEqual(L.switchPlace(school, 'school'), school, 'missing place is school');
assert.strictEqual(L.switchPlace(school, 'gym'), school, 'unknown place ignored');
// edits on the new object never reach the old one
home2.upperB.length = 0;
assert.strictEqual(back.parked.upperB.length, 11);
// defensive: missing days, nothing parked when switching to school
const odd = L.switchPlace({ place: 'home', upperA: [{ name: 'X' }] }, 'school');
assert.deepStrictEqual(planOf(odd), { upperA: [], upperB: [], lowerA: [], lowerB: [] });
assert.deepStrictEqual(planOf(odd.parked), { upperA: [{ name: 'X' }], upperB: [], lowerA: [], lowerB: [] });
// an emptied home plan stays empty, it does not reload HOME_PLAN
const emptied = L.switchPlace(L.switchPlace({ place: 'home', upperA: [], upperB: [], lowerA: [], lowerB: [] }, 'school'), 'home');
assert.deepStrictEqual(DAYS4.map(d => emptied[d].length), [0, 0, 0, 0]);

// progress by place: untagged and imported count as school
const lift = (d, wt, extra) => Object.assign({ date: at(2026, 12, d), workout: 'upperA', exercises: [{ name: 'Row', lift: 'row', weight: wt, weightRaw: String(wt), reps: '8' }] }, extra);
const mixed = [lift(1, 100), lift(2, 110, { place: 'school' }), lift(3, 50, { place: 'home' }), lift(4, 90, { imported: true, workout: null })];
assert.deepStrictEqual(L.progress(mixed, 'home')[0].points.map(x => x.weight), [50]);
assert.deepStrictEqual(L.progress(mixed, 'school')[0].points.map(x => x.weight), [100, 110, 90]);
assert.deepStrictEqual(L.progress(mixed)[0].points.map(x => x.weight), [100, 110, 50, 90]);
assert.deepStrictEqual(L.progress(mixed, undefined), L.progress(mixed));
assert.deepStrictEqual(L.progress(hist), prog, 'no place: same as before');
assert.strictEqual(L.placeOf({}), 'school');
assert.strictEqual(L.placeOf({ place: 'home' }), 'home');

// only the lifts identical on A and B come linked
const linked = d => L.HOME_PLAN[d].filter(e => e.syncGroup).map(e => e.name + '|' + e.syncGroup).sort();
assert.deepStrictEqual(linked('upperA'), linked('upperB'));
assert.deepStrictEqual(linked('lowerA'), linked('lowerB'));
assert.deepStrictEqual([linked('upperA').length, linked('lowerA').length], [3, 8]);
// linked rows are identical on both days, so the first edit changes nothing unexpected
for (const [a, b] of [['upperA', 'upperB'], ['lowerA', 'lowerB']]) {
  for (const e of L.HOME_PLAN[a].filter(x => x.syncGroup)) assert.deepStrictEqual(L.HOME_PLAN[b].find(x => x.syncGroup === e.syncGroup), e);
}
// an export made at home imports as home; older exports as school
const homeExport = L.readExport('workout-data-2026-12-20.json', { workoutData: L.switchPlace({ upperA: [] }, 'home') });
assert.strictEqual(L.importEntry('f', homeExport).place, 'home');
assert.strictEqual(L.importEntry('f', { date: '2026-12-20', rows: [] }).place, 'school');

console.log('all lifts tests passed');
