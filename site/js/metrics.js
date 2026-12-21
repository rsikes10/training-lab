// Training Lab metrics. Pure functions: no network, no DOM. Works in the browser and in Node (for tests).
(function (root) {
  const DAY = 86400000;

  // ---------- helpers ----------
  const toDate = (s) => {
    if (s instanceof Date) return new Date(s.getFullYear(), s.getMonth(), s.getDate());
    const [y, m, d] = String(s).slice(0, 10).split('-').map(Number);
    return new Date(y, m - 1, d);
  };
  const ymd = (d) => {
    const x = toDate(d);
    return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  };
  const addDays = (d, n) => { const x = toDate(d); return new Date(x.getFullYear(), x.getMonth(), x.getDate() + n); };
  const daysBetween = (a, b) => Math.round((toDate(b) - toDate(a)) / DAY);
  const weekStart = (d) => { const x = toDate(d); const dow = (x.getDay() + 6) % 7; return addDays(x, -dow); }; // Monday
  const sum = (xs) => xs.reduce((a, b) => a + b, 0);
  const mean = (xs) => (xs.length ? sum(xs) / xs.length : null);
  const round = (x, step = 1) => (x == null ? null : Math.round(x / step) * step);

  const isRun = (t) => !!t && /running/.test(t);
  const isStrength = (t) => !!t && /strength/.test(t);

  // ---------- lifting ----------
  // Epley estimate of one-rep max, rounded to 2.5 lb
  const e1rm = (w, r) => (r <= 1 ? w : round(w * (1 + r / 30), 2.5));

  const MUSCLES = {
    'back squat': { Quads: 1, Glutes: 0.5 }, 'front squat': { Quads: 1, Glutes: 0.5 },
    'leg press': { Quads: 1, Glutes: 0.5 }, 'walking lunge': { Quads: 1, Glutes: 1 },
    'bulgarian split squat': { Quads: 1, Glutes: 1 }, 'leg extension': { Quads: 1 },
    'deadlift': { Hamstrings: 0.5, Glutes: 1, Back: 0.5 }, 'romanian deadlift': { Hamstrings: 1, Glutes: 0.5 },
    'leg curl': { Hamstrings: 1 }, 'hip thrust': { Glutes: 1 },
    'bench press': { Chest: 1, Triceps: 0.5, Shoulders: 0.5 }, 'incline bench press': { Chest: 1, Shoulders: 0.5, Triceps: 0.5 },
    'dumbbell bench press': { Chest: 1, Triceps: 0.5 }, 'dip': { Chest: 1, Triceps: 1 }, 'push-up': { Chest: 1, Triceps: 0.5 },
    'overhead press': { Shoulders: 1, Triceps: 0.5 }, 'lateral raise': { Shoulders: 1 },
    'pull-up': { Back: 1, Biceps: 0.5 }, 'chin-up': { Back: 1, Biceps: 1 }, 'lat pulldown': { Back: 1, Biceps: 0.5 },
    'barbell row': { Back: 1, Biceps: 0.5 }, 'dumbbell row': { Back: 1, Biceps: 0.5 }, 'cable row': { Back: 1, Biceps: 0.5 },
    'face pull': { Shoulders: 1 }, 'barbell curl': { Biceps: 1 }, 'dumbbell curl': { Biceps: 1 },
    'triceps pushdown': { Triceps: 1 }, 'skull crusher': { Triceps: 1 },
    'standing calf raise': { Calves: 1 }, 'seated calf raise': { Calves: 1 },
    'plank': { Core: 1 }, 'hanging leg raise': { Core: 1 }, 'cable crunch': { Core: 1 },
  };
  const MUSCLE_ORDER = ['Quads', 'Hamstrings', 'Glutes', 'Chest', 'Back', 'Shoulders', 'Biceps', 'Triceps', 'Calves', 'Core'];
  const musclesFor = (ex) => MUSCLES[String(ex).trim().toLowerCase()] || {};

  // Best e1RM per exercise per week (Monday start)
  function e1rmByWeek(sets, exercises) {
    const out = {};
    for (const ex of exercises) {
      const byWeek = new Map();
      for (const s of sets) {
        if (s.exercise.toLowerCase() !== ex.toLowerCase()) continue;
        const wk = ymd(weekStart(s.workout_date));
        byWeek.set(wk, Math.max(byWeek.get(wk) || 0, e1rm(s.weight_lb, s.reps)));
      }
      out[ex] = [...byWeek.entries()].sort().map(([week, v]) => ({ week, e1rm: v }));
    }
    return out;
  }

  // Rep PRs: best weight for exactly 1, 3, 5 and 8 reps, plus best e1RM, per weighted exercise
  function prBoard(sets, recentDays = 30, today = new Date()) {
    const byEx = new Map();
    for (const s of [...sets].sort((a, b) => (a.workout_date < b.workout_date ? -1 : 1))) {
      if (!(s.weight_lb > 0)) continue; // bodyweight-only sets have no weight PR
      const key = s.exercise;
      if (!byEx.has(key)) byEx.set(key, { exercise: key, rm: { 1: null, 3: null, 5: null, 8: null }, e1rm: 0, lastPR: null, recent: {} });
      const b = byEx.get(key);
      for (const n of [1, 3, 5, 8]) {
        if (s.reps === n && (b.rm[n] == null || s.weight_lb > b.rm[n])) {
          b.rm[n] = s.weight_lb; b.lastPR = s.workout_date;
          b.recent[n] = daysBetween(s.workout_date, today) <= recentDays;
        }
      }
      const e = e1rm(s.weight_lb, s.reps);
      if (e > b.e1rm) { b.e1rm = e; b.lastPR = s.workout_date; b.recent.e = daysBetween(s.workout_date, today) <= recentDays; }
    }
    return [...byEx.values()].sort((a, b) => b.e1rm - a.e1rm);
  }

  // Hard sets (RPE >= 7, or unrated) per muscle within the last `days` days
  function hardSetsByMuscle(sets, today = new Date(), days = 7) {
    const counts = Object.fromEntries(MUSCLE_ORDER.map((m) => [m, 0]));
    for (const s of sets) {
      const age = daysBetween(s.workout_date, today);
      if (age < 0 || age >= days) continue;
      if (s.rpe != null && s.rpe < 7) continue;
      for (const [m, w] of Object.entries(musclesFor(s.exercise))) counts[m] = (counts[m] || 0) + w;
    }
    return MUSCLE_ORDER.map((m) => ({ muscle: m, sets: counts[m] })).filter((x) => x.sets > 0 || ['Quads', 'Hamstrings', 'Glutes', 'Chest', 'Back', 'Shoulders'].includes(x.muscle));
  }

  // Share of working sets by % of current best e1RM, last `days` days
  function intensityMix(sets, today = new Date(), days = 28) {
    const best = {};
    for (const s of sets) best[s.exercise] = Math.max(best[s.exercise] || 0, e1rm(s.weight_lb, s.reps));
    const bins = [['<60%', 0, 0.6], ['60–70', 0.6, 0.7], ['70–80', 0.7, 0.8], ['80–90', 0.8, 0.9], ['90%+', 0.9, 9]];
    const counts = bins.map(() => 0);
    let n = 0;
    for (const s of sets) {
      const age = daysBetween(s.workout_date, today);
      if (age < 0 || age >= days || !best[s.exercise] || !s.weight_lb) continue;
      const pct = s.weight_lb / best[s.exercise];
      const i = bins.findIndex(([, lo, hi]) => pct >= lo && pct < hi);
      if (i >= 0) { counts[i]++; n++; }
    }
    return bins.map(([label], i) => ({ label, pct: n ? Math.round((counts[i] / n) * 100) : 0 }));
  }

  function liftWeekSummary(sets, today = new Date()) {
    // rolling: last 7 days vs the 7 days before that
    const age = (s) => daysBetween(s.workout_date, today);
    const thisWeek = sets.filter((s) => age(s) >= 0 && age(s) < 7);
    const lastWeek = sets.filter((s) => age(s) >= 7 && age(s) < 14);
    const vol = (xs) => sum(xs.map((s) => s.weight_lb * s.reps));
    const rpes = thisWeek.map((s) => s.rpe).filter((x) => x != null);
    return { volume: vol(thisWeek), volumeLastWeek: vol(lastWeek), avgRPE: mean(rpes), sets: thisWeek.length };
  }

  // DOTS score (lb inputs, male coefficients by default)
  function dots(totalLb, bodyweightLb, female = false) {
    if (!totalLb || !bodyweightLb) return null;
    const bw = bodyweightLb / 2.20462, total = totalLb / 2.20462;
    const c = female ? [-0.0000010706, 0.0005158568, -0.1126655495, 13.6175032, -57.96288]
                     : [-0.000001093, 0.0007391293, -0.1918759221, 24.0900756, -307.75076];
    const den = c[0] * bw ** 4 + c[1] * bw ** 3 + c[2] * bw ** 2 + c[3] * bw + c[4];
    return round((total * 500) / den, 0.1);
  }

  // ---------- load (lifts + runs in one unit: RPE x minutes) ----------
  function rpeFromHR(avgHR, maxHR) {
    if (!avgHR || !maxHR) return 4;
    const p = avgHR / maxHR;
    if (p < 0.6) return 2; if (p < 0.7) return 3; if (p < 0.8) return 5;
    if (p < 0.87) return 7; if (p < 0.93) return 8.5; return 9.5;
  }

  // Returns sessions: [{date, kind:'Lift'|'Run'|'Other', name, minutes, load, detail}]
  function buildSessions(activities, sets, cfg = {}) {
    const maxHR = cfg.maxHR || 190;
    const setsByDate = new Map();
    for (const s of sets) {
      const k = ymd(s.workout_date);
      if (!setsByDate.has(k)) setsByDate.set(k, []);
      setsByDate.get(k).push(s);
    }
    const sessions = [];
    const usedLiftDates = new Set();
    for (const a of activities) {
      const date = ymd(a.start_local);
      const minutes = (a.duration_s || 0) / 60;
      if (isStrength(a.type_key) && setsByDate.has(date) && !usedLiftDates.has(date)) {
        usedLiftDates.add(date);
        sessions.push(liftSession(date, setsByDate.get(date), minutes, a));
        continue;
      }
      const rpe = rpeFromHR(a.avg_hr, maxHR);
      const run = isRun(a.type_key);
      sessions.push({
        date, kind: run ? 'Run' : isStrength(a.type_key) ? 'Lift' : 'Other',
        name: run ? `${(a.distance_m / 1609.344).toFixed(1)} mi run` : (a.name || a.type_key || 'Activity'),
        minutes, load: minutes * rpe, activity: a,
      });
    }
    for (const [date, ss] of setsByDate) {
      if (!usedLiftDates.has(date)) sessions.push(liftSession(date, ss, null, null));
    }
    return sessions.sort((a, b) => (a.date < b.date ? 1 : -1));
  }

  function liftSession(date, ss, minutes, activity) {
    const rpes = ss.map((s) => s.rpe).filter((x) => x != null);
    const sRPE = mean(rpes) || 7;
    const mins = minutes || ss.length * 3; // ~3 min per set when the watch didn't record it
    const names = [...new Set(ss.map((s) => s.session_name).filter(Boolean))];
    const top = [...ss].sort((a, b) => e1rm(b.weight_lb, b.reps) - e1rm(a.weight_lb, a.reps))[0];
    return {
      date, kind: 'Lift', name: (names[0] ? names[0] + ' · ' : '') + `${top.exercise} ${top.weight_lb} x ${top.reps}`,
      minutes: mins, load: mins * sRPE, sets: ss.length, activity,
    };
  }

  function dailyLoad(sessions) {
    const m = new Map();
    for (const s of sessions) m.set(s.date, (m.get(s.date) || 0) + s.load);
    return m;
  }

  // Fitness (42-day EWMA), fatigue (7-day EWMA), form = fitness - fatigue
  function pmc(sessions, endDate = new Date(), days = 90) {
    const load = dailyLoad(sessions);
    const dates = [...load.keys()].sort();
    const first = dates.length ? toDate(dates[0]) : addDays(endDate, -days);
    const start = addDays(endDate, -days + 1);
    let ctl = 0, atl = 0;
    const out = [];
    for (let d = first < start ? first : start; daysBetween(d, endDate) >= 0; d = addDays(d, 1)) {
      const l = load.get(ymd(d)) || 0;
      ctl += (l - ctl) / 42;
      atl += (l - atl) / 7;
      if (daysBetween(start, d) >= 0) out.push({ date: ymd(d), load: l, fitness: ctl, fatigue: atl, form: ctl - atl });
    }
    return out;
  }

  // Acute:chronic workload ratio (7-day avg vs 28-day avg)
  function acwr(sessions, today = new Date()) {
    const load = dailyLoad(sessions);
    const avg = (n) => sum([...Array(n).keys()].map((i) => load.get(ymd(addDays(today, -i))) || 0)) / n;
    const chronic = avg(28);
    return chronic ? avg(7) / chronic : null;
  }

  // Session Score+: session load vs your average session load over the window (100 = average)
  function scorePlus(sessions, today = new Date(), windowDays = 90) {
    const recent = sessions.filter((s) => daysBetween(s.date, today) < windowDays);
    // fall back to all sessions when the recent window is empty (e.g. after a long break)
    const avg = mean((recent.length >= 3 ? recent : sessions).map((s) => s.load));
    return sessions.map((s) => ({ ...s, score: avg ? Math.round((s.load / avg) * 100) : null }));
  }

  // 26-week calendar of training load levels 0..4
  function heatmap(sessions, today = new Date(), weeks = 26) {
    const load = dailyLoad(sessions);
    const vals = [...load.values()].filter((v) => v > 0).sort((a, b) => a - b);
    const q = (p) => vals[Math.floor(p * (vals.length - 1))] || 0;
    const cuts = [q(0.25), q(0.5), q(0.75)];
    const firstMonday = addDays(weekStart(today), -7 * (weeks - 1));
    const cols = [];
    let trainingDays = 0, streak = 0, best = 0;
    for (let w = 0; w < weeks; w++) {
      const col = [];
      for (let d = 0; d < 7; d++) {
        const day = addDays(firstMonday, w * 7 + d);
        const future = daysBetween(day, today) < 0;
        const l = load.get(ymd(day)) || 0;
        const level = future ? -1 : l <= 0 ? 0 : l <= cuts[0] ? 1 : l <= cuts[1] ? 2 : l <= cuts[2] ? 3 : 4;
        if (!future) {
          if (l > 0) { trainingDays++; streak++; best = Math.max(best, streak); } else streak = 0;
        }
        col.push({ date: ymd(day), level });
      }
      cols.push(col);
    }
    return { cols, trainingDays, longestStreak: best };
  }

  // ---------- running ----------
  const MI = 1609.344;
  function runs(activities) { return activities.filter((a) => isRun(a.type_key) && a.distance_m > 0); }

  function weeklyMileage(activities, today = new Date(), weeks = 12) {
    const rs = runs(activities);
    const ws0 = addDays(weekStart(today), -7 * (weeks - 1));
    return [...Array(weeks).keys()].map((i) => {
      const ws = addDays(ws0, 7 * i);
      const wk = rs.filter((r) => { const d = daysBetween(ws, r.start_local); return d >= 0 && d < 7; });
      const miles = wk.map((r) => r.distance_m / MI);
      return { week: ymd(ws), miles: sum(miles), longRun: miles.length ? Math.max(...miles) : 0 };
    });
  }

  // Aerobic efficiency: meters per heartbeat on easy runs (avg HR under the easy ceiling)
  function aerobicEfficiency(activities, cfg = {}, today = new Date(), days = 90) {
    const ceiling = cfg.easyHRCeiling || Math.round((cfg.maxHR || 190) * 0.8);
    const pts = runs(activities)
      .filter((r) => r.avg_hr && r.avg_speed_mps && r.avg_hr <= ceiling && daysBetween(r.start_local, today) < days)
      .map((r) => ({ date: ymd(r.start_local), value: (r.avg_speed_mps * 60) / r.avg_hr }))
      .sort((a, b) => (a.date < b.date ? -1 : 1));
    return pts.map((p) => {
      const win = pts.filter((q) => daysBetween(q.date, p.date) >= 0 && daysBetween(q.date, p.date) < 14);
      return { ...p, rolling: mean(win.map((q) => q.value)) };
    });
  }

  function hrZones(activities, today = new Date(), days = 30) {
    const tot = [0, 0, 0, 0, 0];
    for (const a of runs(activities)) {
      if (daysBetween(a.start_local, today) >= days || !a.hr_zone_s) continue;
      a.hr_zone_s.forEach((s, i) => { tot[i] += s || 0; });
    }
    const all = sum(tot);
    return tot.map((s, i) => ({ zone: i + 1, pct: all ? Math.round((s / all) * 100) : 0 }));
  }

  // Riegel race predictions from your best recent effort (>= 3 km, last 60 days)
  function racePredictions(activities, today = new Date(), days = 60) {
    const cands = runs(activities).filter((r) => r.distance_m >= 3000 && r.duration_s > 0 && daysBetween(r.start_local, today) < days);
    if (!cands.length) return null;
    const riegel = (t, d1, d2) => t * Math.pow(d2 / d1, 1.06);
    const best = cands.reduce((b, r) => (riegel(r.duration_s, r.distance_m, 5000) < riegel(b.duration_s, b.distance_m, 5000) ? r : b));
    const targets = [['5K', 5000], ['10K', 10000], ['Half', 21097.5], ['Marathon', 42195]];
    return {
      basis: best,
      rows: targets.map(([label, d]) => {
        const t = riegel(best.duration_s, best.distance_m, d);
        return { label, seconds: t, paceSecPerMile: t / (d / MI) };
      }),
    };
  }

  // ---------- formatting ----------
  const fmtTime = (sec) => {
    if (sec == null) return '–';
    sec = Math.round(sec);
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
  };
  const fmtPace = (secPerMile) => (secPerMile ? fmtTime(secPerMile) + ' /mi' : '–');

  const api = {
    ymd, toDate, addDays, daysBetween, weekStart, mean, sum, round, isRun, isStrength,
    e1rm, MUSCLES, MUSCLE_ORDER, e1rmByWeek, prBoard, hardSetsByMuscle, intensityMix, liftWeekSummary, dots,
    rpeFromHR, buildSessions, pmc, acwr, scorePlus, heatmap,
    runs, weeklyMileage, aerobicEfficiency, hrZones, racePredictions, fmtTime, fmtPace, MI,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TL = api;
})(typeof window !== 'undefined' ? window : globalThis);
