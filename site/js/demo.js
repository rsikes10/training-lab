// Synthetic data for previewing the dashboard (index.html?demo=1) and for tests. Deterministic.
(function (root) {
  function makeDemo(today = new Date(), days = 120) {
    let seed = 7;
    const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const TL = root.TL || require('./metrics.js');
    const activities = [], sets = [];
    let id = 1000;
    const lifts = {
      'Lower A': [['Back squat', 255, 335, 5, 5], ['Romanian deadlift', 165, 215, 3, 8], ['Walking lunge', 40, 55, 3, 10]],
      'Upper A': [['Bench press', 185, 215, 4, 6], ['Barbell row', 155, 185, 4, 8], ['Lateral raise', 20, 25, 3, 15]],
      'Lower B': [['Deadlift', 315, 375, 3, 3], ['Leg press', 270, 360, 3, 10], ['Standing calf raise', 115, 145, 3, 12]],
      'Upper B': [['Overhead press', 105, 125, 4, 6], ['Pull-up', 0, 0, 4, 8], ['Dumbbell curl', 30, 35, 3, 12]],
    };
    const plan = { 1: 'Lower A', 2: 'Upper A', 4: 'Lower B', 5: 'Upper B' }; // Mon, Tue, Thu, Fri
    for (let i = days; i >= 0; i--) {
      const d = TL.addDays(today, -i);
      const date = TL.ymd(d);
      const dow = d.getDay();
      const prog = 1 - i / days;
      if (rand() < 0.1) continue; // missed day
      if (plan[dow]) {
        const sess = plan[dow];
        let n = 0;
        for (const [ex, w0, w1, nSets, reps] of lifts[sess]) {
          const w = Math.round((w0 + (w1 - w0) * prog) / 5) * 5;
          for (let k = 0; k < nSets; k++) {
            n++;
            const rpe = Math.min(10, Math.round((7 + k * 0.5 + (rand() - 0.5)) * 2) / 2);
            sets.push({ id: id++, workout_date: date, session_name: sess, exercise: ex, set_number: k + 1, weight_lb: w, reps, rpe });
          }
        }
        activities.push({ garmin_id: id++, type_key: 'strength_training', name: 'Strength', start_local: date + ' 06:00:00',
          duration_s: n * 3.3 * 60, avg_hr: 112 + rand() * 12, max_hr: 160, distance_m: 0 });
      }
      if (dow === 3 || dow === 6 || dow === 0) {
        const long = dow === 6;
        const miles = long ? 5 + prog * 3.5 + rand() : 3 + rand() * 1.5 + (dow === 3 ? 1 : 0);
        const tempo = dow === 3 && rand() < 0.5;
        const pace = (tempo ? 505 : 570) - prog * 20 + rand() * 15; // sec per mile
        const hr = tempo ? 162 + rand() * 5 : 140 + rand() * 8;
        const dur = miles * pace;
        const z = tempo ? [0.05, 0.2, 0.35, 0.3, 0.1] : [0.25, 0.6, 0.12, 0.03, 0];
        activities.push({ garmin_id: id++, type_key: 'running', name: long ? 'Long run' : tempo ? 'Tempo' : 'Easy run',
          start_local: date + ' 07:00:00', duration_s: dur, distance_m: miles * 1609.344, avg_speed_mps: (miles * 1609.344) / dur,
          avg_hr: hr, max_hr: hr + 15, hr_zone_s: z.map((p) => p * dur) });
      }
    }
    return { activities, sets, bodyweight: 187.5 };
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = makeDemo;
  else root.TL_DEMO = makeDemo;
})(typeof window !== 'undefined' ? window : globalThis);
