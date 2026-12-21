// Run with: node tests/metrics.test.js
const assert = require('assert');
const TL = require('../site/js/metrics.js');
globalThis.TL = TL;
const makeDemo = require('../site/js/demo.js');

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log('ok -', name); };

test('Epley e1RM', () => {
  assert.strictEqual(TL.e1rm(275, 5), 320);
  assert.strictEqual(TL.e1rm(300, 1), 300);
  assert.strictEqual(TL.e1rm(225, 3), 247.5);
});

test('dates: addDays, weekStart, daysBetween', () => {
  assert.strictEqual(TL.ymd(TL.addDays('2026-03-07', 2)), '2026-03-09'); // across US DST change
  assert.strictEqual(TL.ymd(TL.weekStart('2026-12-21')), '2026-12-21'); // Monday
  assert.strictEqual(TL.ymd(TL.weekStart('2026-12-27')), '2026-12-21'); // Sunday -> previous Monday
  assert.strictEqual(TL.daysBetween('2026-12-01', '2026-12-21'), 20);
});

test('PR board: best weight at exact rep counts, skips bodyweight', () => {
  const sets = [
    { workout_date: '2026-11-01', exercise: 'Back squat', weight_lb: 275, reps: 5 },
    { workout_date: '2026-11-08', exercise: 'Back squat', weight_lb: 295, reps: 3 },
    { workout_date: '2026-11-15', exercise: 'Back squat', weight_lb: 315, reps: 1 },
    { workout_date: '2026-11-20', exercise: 'Back squat', weight_lb: 280, reps: 4 },
    { workout_date: '2026-11-20', exercise: 'Pull-up', weight_lb: 0, reps: 8 },
  ];
  const board = TL.prBoard(sets, 30, new Date(2026, 11, 21));
  assert.strictEqual(board.length, 1);
  const [b] = board;
  assert.deepStrictEqual(b.rm, { 1: 315, 3: 295, 5: 275, 8: null });
  assert.strictEqual(b.e1rm, 325); // 295 x 3
});

test('fitness/fatigue converge to a steady load', () => {
  const sessions = [];
  for (let i = 0; i < 300; i++) sessions.push({ date: TL.ymd(TL.addDays('2026-12-21', -i)), load: 100 });
  const p = TL.pmc(sessions, new Date(2026, 11, 21), 30);
  const last = p[p.length - 1];
  assert.ok(Math.abs(last.fitness - 100) < 1 && Math.abs(last.fatigue - 100) < 0.01 && Math.abs(last.form) < 1);
  assert.ok(Math.abs(TL.acwr(sessions, new Date(2026, 11, 21)) - 1) < 1e-9);
});

test('DOTS is in a sane range', () => {
  const v = TL.dots(972.5, 187.5);
  assert.ok(v > 250 && v < 350, v);
});

test('Riegel predictions scale up from a 5K', () => {
  const acts = [{ type_key: 'running', start_local: '2026-12-15 07:00:00', distance_m: 5000, duration_s: 1500 }];
  const r = TL.racePredictions(acts, new Date(2026, 11, 21));
  assert.strictEqual(Math.round(r.rows[0].seconds), 1500);
  assert.ok(r.rows[1].seconds > 3000 && r.rows[1].seconds < 3200);
});

test('demo data runs through every metric without errors', () => {
  const today = new Date(2026, 11, 21);
  const d = makeDemo(today);
  assert.ok(d.sets.length > 100 && d.activities.length > 50);
  const sessions = TL.scorePlus(TL.buildSessions(d.activities, d.sets, { maxHR: 190 }), today);
  // a strength activity and its logged sets on the same day count once
  const liftDays = new Set(d.sets.map((s) => s.workout_date));
  assert.strictEqual(sessions.filter((s) => s.kind === 'Lift').length, liftDays.size);
  const p = TL.pmc(sessions, today, 90);
  assert.strictEqual(p.length, 90);
  assert.ok(p.every((x) => Number.isFinite(x.fitness) && Number.isFinite(x.form)));
  const h = TL.heatmap(sessions, today);
  assert.strictEqual(h.cols.length, 26);
  assert.ok(TL.hardSetsByMuscle(d.sets, today).some((m) => m.muscle === 'Quads' && m.sets > 0));
  assert.strictEqual(TL.sum(TL.intensityMix(d.sets, today).map((x) => x.pct)) >= 98, true);
  assert.strictEqual(TL.weeklyMileage(d.activities, today).length, 12);
  assert.ok(TL.aerobicEfficiency(d.activities, { maxHR: 190, easyHRCeiling: 152 }, today).length > 5);
  assert.ok(TL.racePredictions(d.activities, today));
  const e = TL.e1rmByWeek(d.sets, ['Back squat']);
  assert.ok(e['Back squat'].length > 10);
});

console.log(`\n${passed} tests passed`);
