// Dashboard: loads your data (or demo data with ?demo=1) and renders every section.
(function () {
  const $ = (id) => document.getElementById(id);
  const cfg = window.TL_CONFIG || {};
  const C = { lime: '#C8F25A', blue: '#5AB8FF', orange: '#FF8A3D', grid: '#262A33', muted: '#9AA1AD', dim: '#2B4A63', dimLime: '#5C7A26' };
  const charts = {};
  const fmt = (x, d = 0) => (x == null || Number.isNaN(x) ? '–' : Number(x).toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d }));
  const shortDate = (s) => TL.toDate(s).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const kpi = (label, value, note, cls = '') => `<div class="kpi"><div class="label">${label}</div><div class="value">${value}</div><div class="note ${cls}">${note || ''}</div></div>`;
  const empty = (msg) => `<div class="empty">${msg}</div>`;

  // Miles in the last 7 days, and the average 7-day total over the 4 weeks before that
  function rollingMiles(activities, today) {
    const rs = TL.runs(activities);
    const between = (a, b) => TL.sum(rs.filter((r) => { const age = TL.daysBetween(r.start_local, today); return age >= a && age < b; }).map((r) => r.distance_m / TL.MI));
    const longest = TL.runs(activities).filter((r) => TL.daysBetween(r.start_local, today) < 7).reduce((m, r) => Math.max(m, r.distance_m / TL.MI), 0);
    return { miles: between(0, 7), avg4: between(7, 35) / 4, longest };
  }

  function chart(id, config) {
    if (charts[id]) charts[id].destroy();
    Chart.defaults.color = C.muted;
    Chart.defaults.font.family = 'Inter, system-ui, sans-serif';
    charts[id] = new Chart($(id), config);
  }
  const axes = (extra = {}) => ({
    x: { grid: { display: false }, ticks: { maxTicksLimit: 6, maxRotation: 0 }, ...(extra.x || {}) },
    y: { grid: { color: C.grid }, border: { display: false }, ...(extra.y || {}) },
  });
  const base = { responsive: true, maintainAspectRatio: false, animation: false, interaction: { mode: 'index', intersect: false } };

  // ---------- tabs ----------
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-tab]');
    if (!t) return;
    document.querySelectorAll('[data-tab]').forEach((b) => b.setAttribute('aria-selected', String(b === t)));
    ['overview', 'lifting', 'running'].forEach((id) => { $(id).hidden = id !== t.dataset.tab; });
    Object.values(charts).forEach((c) => c.resize());
  });

  // ---------- data ----------
  async function load() {
    if (new URLSearchParams(location.search).has('demo')) {
      $('demo-badge').hidden = false;
      return TL_DEMO(new Date());
    }
    const since = TL.ymd(TL.addDays(new Date(), -400));
    const cols = 'garmin_id,name,type_key,start_local,duration_s,distance_m,avg_speed_mps,avg_hr,max_hr,training_load,hr_zone_s';
    const [acts, sets, bw] = await Promise.all([
      TL_SB.from('activities').select(cols).gte('start_local', since).order('start_local').limit(5000),
      TL_SB.from('lift_sets').select('*').order('workout_date').limit(20000),
      TL_SB.from('bodyweight').select('*').order('day', { ascending: false }).limit(1),
    ]);
    for (const r of [acts, sets, bw]) if (r.error) throw r.error;
    return { activities: acts.data, sets: sets.data, bodyweight: bw.data[0]?.weight_lb || cfg.bodyweightLb };
  }

  // ---------- overview ----------
  function renderOverview(d, today) {
    const sessions = TL.scorePlus(TL.buildSessions(d.activities, d.sets, cfg), today);
    const p = TL.pmc(sessions, today, 90);
    const last = p[p.length - 1];
    const ago = p[p.length - 29];
    const week = sessions.filter((s) => TL.daysBetween(s.date, today) < 7);
    const lifts = week.filter((s) => s.kind === 'Lift').length, runsN = week.filter((s) => s.kind === 'Run').length;
    const { miles: thisMiles, avg4 } = rollingMiles(d.activities, today);
    const ratio = TL.acwr(sessions, today);
    const prs = TL.prBoard(d.sets, 30, today);
    const topLift = (cfg.bigThree || []).map((n) => prs.find((p) => p.exercise.toLowerCase() === n.toLowerCase())).find(Boolean) || prs[0];

    $('ov-title').textContent = 'Last 7 days';
    $('ov-sub').textContent = `${week.length} sessions · ${lifts} lifts, ${runsN} runs`;
    const fitDelta = last && ago ? last.fitness - ago.fitness : null;
    $('ov-kpis').innerHTML = [
      kpi('Fitness (42-day load)', fmt(last?.fitness, 1), fitDelta == null ? '' : `${fitDelta >= 0 ? '▲' : '▼'} ${fmt(Math.abs(fitDelta), 1)} vs 4 weeks ago`, fitDelta >= 0 ? 'lime' : 'orange'),
      kpi('Form (fitness − fatigue)', (last?.form >= 0 ? '+' : '') + fmt(last?.form, 1), last ? (last.form >= 0 ? 'Fresh enough for a hard day' : 'Carrying fatigue: keep today easy') : ''),
      kpi(topLift ? `${TL_escape(topLift.exercise)} e1RM` : 'Top lift e1RM', topLift ? `${fmt(topLift.e1rm, topLift.e1rm % 1 ? 1 : 0)} <small>lb</small>` : '–', topLift ? 'Best estimate so far' : 'Log a set to start'),
      kpi('Miles, last 7 days', fmt(thisMiles, 1), avg4 ? `${thisMiles >= avg4 ? '▲' : '▼'} ${fmt(Math.abs((thisMiles / avg4 - 1) * 100))}% vs 4-week avg` : '', 'blue'),
      kpi('Load ramp (acute:chronic)', fmt(ratio, 2), 'Safe zone 0.8–1.3'),
    ].join('');

    const labels = p.map((x) => shortDate(x.date));
    chart('ch-pmc', { type: 'line', data: { labels, datasets: [
      { label: 'Fitness (42d)', data: p.map((x) => x.fitness), borderColor: C.lime, borderWidth: 3, pointRadius: 0, tension: 0.3 },
      { label: 'Fatigue (7d)', data: p.map((x) => x.fatigue), borderColor: C.orange, borderWidth: 2, borderDash: [6, 5], pointRadius: 0, tension: 0.3 },
    ] }, options: { ...base, scales: axes(), plugins: { legend: { position: 'top', align: 'end', labels: { boxWidth: 18, boxHeight: 2 } } } } });
    chart('ch-form', { type: 'bar', data: { labels, datasets: [
      { label: 'Form', data: p.map((x) => x.form), backgroundColor: p.map((x) => (x.form >= 0 ? C.blue : C.orange)), barPercentage: 0.7, categoryPercentage: 1 },
    ] }, options: { ...base, scales: axes({ x: { ticks: { display: false } } }), plugins: { legend: { display: false } } } });

    const h = TL.heatmap(sessions, today);
    $('heat-sub').textContent = `26 weeks · ${h.trainingDays} training days · longest streak ${h.longestStreak} days`;
    $('heat').innerHTML = h.cols.map((col) => `<div class="col">${col.map((c) => `<div class="c lv${c.level}" title="${c.date}"></div>`).join('')}</div>`).join('');

    $('acwr').textContent = fmt(ratio, 2);
    $('acwr').className = ratio == null ? '' : ratio > 1.5 ? 'orange' : ratio > 1.3 ? 'orange' : ratio < 0.8 ? 'blue' : 'lime';
    $('acwr-note').textContent = ratio == null ? 'Needs a few weeks of history.' : ratio > 1.5 ? 'Big jump in load. Consider an easier few days.' : ratio > 1.3 ? 'Ramping fast. Watch for aches.' : ratio < 0.8 ? 'Lighter than usual. Fine for a recovery week.' : 'Building at a sustainable rate.';

    const rows = sessions.slice(0, 10);
    $('sessions').innerHTML = rows.length ? `<table class="t" style="min-width:600px"><thead><tr>
      <th scope="col" style="width:12%">Date</th><th scope="col" style="width:38%">Session</th><th scope="col" style="width:12%">Type</th>
      <th scope="col" class="num" style="width:12%">Time</th><th scope="col" class="num" style="width:12%">Load</th><th scope="col" class="num" style="width:14%">Score+</th></tr></thead><tbody>
      ${rows.map((s) => `<tr><td class="muted">${shortDate(s.date)}</td><th scope="row">${TL_escape(s.name)}</th>
        <td class="${s.kind === 'Run' ? 'blue' : s.kind === 'Lift' ? 'lime' : 'muted'}">${s.kind}</td>
        <td class="num">${fmt(s.minutes)} min</td><td class="num">${fmt(s.load)}</td>
        <td class="num"><span class="chip ${s.score >= 110 ? 'hi' : ''}">${s.score ?? '–'}</span></td></tr>`).join('')}
      </tbody></table>` : empty('No sessions yet. Log a set or sync a Garmin activity.');
  }

  // ---------- lifting ----------
  function renderLifting(d, today) {
    const prs = TL.prBoard(d.sets, 30, today);
    const sum = TL.liftWeekSummary(d.sets, today);
    const bestOf = (name) => prs.find((p) => p.exercise.toLowerCase() === name.toLowerCase())?.e1rm || 0;
    const big = (cfg.bigThree || []).map(bestOf);
    const total = big.every((x) => x > 0) ? TL.sum(big) : null;
    const volDelta = sum.volumeLastWeek ? (sum.volume / sum.volumeLastWeek - 1) * 100 : null;
    $('lf-kpis').innerHTML = [
      kpi('Big 3 total (e1RM)', total ? `${fmt(total, total % 1 ? 1 : 0)} <small>lb</small>` : '–', total ? (cfg.bigThree || []).join(' / ') : 'Log squat, bench and deadlift to see this'),
      kpi('DOTS score', fmt(TL.dots(total, d.bodyweight, cfg.female), 1), d.bodyweight ? `At ${d.bodyweight} lb bodyweight` : 'Add bodyweight in config.js'),
      kpi('Volume load, last 7 days', `${fmt(sum.volume)} <small>lb</small>`, volDelta == null ? '' : `${volDelta >= 0 ? '▲' : '▼'} ${fmt(Math.abs(volDelta))}% vs last week`, volDelta >= 0 ? 'lime' : 'orange'),
      kpi('Average RPE, last 7 days', fmt(sum.avgRPE, 1), `${sum.sets} sets logged`),
    ].join('');

    // e1RM trend: the big three if logged, else your three most-logged lifts
    const counts = {};
    d.sets.forEach((s) => { counts[s.exercise] = (counts[s.exercise] || 0) + 1; });
    let lifts = (cfg.bigThree || []).filter((n) => Object.keys(counts).some((k) => k.toLowerCase() === n.toLowerCase()));
    if (lifts.length < 2) lifts = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k]) => k);
    const series = TL.e1rmByWeek(d.sets.filter((s) => TL.daysBetween(s.workout_date, today) < 7 * 20), lifts);
    const weeks = [...new Set(Object.values(series).flat().map((x) => x.week))].sort();
    const colors = [C.lime, C.blue, C.orange];
    chart('ch-e1rm', { type: 'line', data: { labels: weeks.map(shortDate), datasets: lifts.map((ex, i) => ({
      label: ex, data: weeks.map((w) => series[ex].find((x) => x.week === w)?.e1rm ?? null), spanGaps: true,
      borderColor: colors[i], backgroundColor: colors[i], borderWidth: 3, borderDash: i === 1 ? [7, 5] : [], pointRadius: 2, tension: 0.25,
    })) }, options: { ...base, scales: axes(), plugins: { legend: { position: 'top', align: 'end', labels: { boxWidth: 18, boxHeight: 2 } } } } });

    const ms = TL.hardSetsByMuscle(d.sets, today, 7);
    $('muscles').innerHTML = ms.map((m) => `<div class="hbar"><div class="name">${m.muscle}</div>
      <div class="track"><div class="band"></div><div class="fill" style="width:${Math.min(100, (m.sets / 24) * 100)}%;background:${m.sets < 10 ? C.orange : C.lime}"></div></div>
      <div class="n">${fmt(m.sets, m.sets % 1 ? 1 : 0)} <span class="muted" style="font:400 11px Inter">${m.sets < 10 ? 'low' : ''}</span></div></div>`).join('');

    const mix = TL.intensityMix(d.sets, today, 28);
    chart('ch-int', { type: 'bar', data: { labels: mix.map((m) => m.label), datasets: [
      { data: mix.map((m) => m.pct), backgroundColor: mix.map((_, i) => (i >= 3 ? C.lime : C.dimLime)), borderRadius: 4 },
    ] }, options: { ...base, scales: axes({ y: { ticks: { callback: (v) => v + '%' } } }), plugins: { legend: { display: false } } } });

    const cell = (v, hi) => `<td class="num ${hi ? 'lime' : ''}">${v == null ? '–' : fmt(v, v % 1 ? 1 : 0)}</td>`;
    $('prs').innerHTML = prs.length ? `<table class="t" style="min-width:640px"><thead><tr>
      <th scope="col" style="width:22%">Lift</th><th scope="col" class="num" style="width:12%">1RM</th><th scope="col" class="num" style="width:12%">3RM</th>
      <th scope="col" class="num" style="width:12%">5RM</th><th scope="col" class="num" style="width:12%">8RM</th><th scope="col" class="num" style="width:14%">e1RM</th>
      <th scope="col" class="num" style="width:16%">Last PR</th></tr></thead><tbody>
      ${prs.slice(0, 12).map((p) => `<tr><th scope="row">${TL_escape(p.exercise)}</th>${cell(p.rm[1], p.recent[1])}${cell(p.rm[3], p.recent[3])}${cell(p.rm[5], p.recent[5])}${cell(p.rm[8], p.recent[8])}
        <td class="num" style="font-family:'Space Grotesk',Inter,sans-serif;font-weight:600">${fmt(p.e1rm, p.e1rm % 1 ? 1 : 0)}</td><td class="num muted">${p.lastPR ? shortDate(p.lastPR) : '–'}</td></tr>`).join('')}
      </tbody></table>` : empty('No lifts logged yet.');
  }

  // ---------- running ----------
  function renderRunning(d, today) {
    const wk = TL.weeklyMileage(d.activities, today, 12);
    const roll = rollingMiles(d.activities, today);
    const cur = { miles: roll.miles }, avg4 = roll.avg4;
    const share = roll.miles ? roll.longest / roll.miles : null;
    const eff = TL.aerobicEfficiency(d.activities, cfg, today, 90);
    const effNow = eff.length ? eff[eff.length - 1].rolling : null;
    const effThen = eff.length ? eff[0].rolling : null;
    const race = TL.racePredictions(d.activities, today);
    const half = race?.rows.find((r) => r.label === 'Half');
    $('rn-kpis').innerHTML = [
      kpi('Miles, last 7 days', fmt(cur.miles, 1), avg4 ? `${cur.miles >= avg4 ? '▲' : '▼'} ${fmt(Math.abs((cur.miles / avg4 - 1) * 100))}% vs 4-week avg` : '', 'blue'),
      kpi('Long run share', share == null ? '–' : fmt(share * 100) + '%', share > 0.35 ? 'Above the ~30–35% guideline' : 'Within guideline', share > 0.35 ? 'orange' : ''),
      kpi('Aerobic efficiency', effNow ? fmt(effNow, 2) + ' <small>m/beat</small>' : '–', effNow && effThen ? `${effNow >= effThen ? '▲' : '▼'} ${fmt(Math.abs((effNow / effThen - 1) * 100), 1)}% over 90 days` : 'Needs easy runs with HR', 'blue'),
      kpi('Half marathon prediction', half ? TL.fmtTime(half.seconds) : '–', race ? `From ${shortDate(race.basis.start_local)} run (Riegel)` : 'Needs a 3K+ run in the last 60 days'),
    ].join('');

    chart('ch-miles', { type: 'bar', data: { labels: wk.map((w) => shortDate(w.week)), datasets: [
      { label: 'Long run', data: wk.map((w) => w.longRun), backgroundColor: C.blue, stack: 'm' },
      { label: 'Other runs', data: wk.map((w) => w.miles - w.longRun), backgroundColor: C.dim, borderRadius: { topLeft: 3, topRight: 3 }, stack: 'm' },
    ] }, options: { ...base, scales: axes({ x: { stacked: true }, y: { stacked: true } }), plugins: { legend: { position: 'top', align: 'end', labels: { boxWidth: 10 } } } } });

    const z = TL.hrZones(d.activities, today, 30);
    const zc = ['#2B4A63', C.blue, C.lime, C.orange, '#FF5A5A'];
    const zn = ['Z1 Recovery', 'Z2 Aerobic', 'Z3 Tempo', 'Z4 Threshold', 'Z5 VO2 max'];
    $('zones').innerHTML = z.every((x) => !x.pct) ? empty('No heart-rate zone data yet.') : `
      <div style="display:flex;height:28px;border-radius:6px;overflow:hidden;gap:2px">${z.map((x, i) => `<div style="width:${x.pct}%;background:${zc[i]}"></div>`).join('')}</div>
      <div style="display:flex;flex-direction:column;gap:10px;margin-top:18px">${z.map((x, i) => `<div style="display:flex;justify-content:space-between"><span style="display:flex;align-items:center;gap:8px"><span style="width:10px;height:10px;border-radius:2px;background:${zc[i]}"></span>${zn[i]}</span><span>${x.pct}%</span></div>`).join('')}</div>`;

    $('eff-sub').textContent = `Meters per heartbeat on easy runs (avg HR ≤ ${cfg.easyHRCeiling || 'easy ceiling'}), with 14-day rolling average. Up = more pace for the same effort.`;
    chart('ch-eff', { type: 'line', data: { labels: eff.map((e) => shortDate(e.date)), datasets: [
      { label: 'Run', data: eff.map((e) => e.value), showLine: false, pointRadius: 3, pointBackgroundColor: C.dim, borderColor: C.dim },
      { label: '14-day avg', data: eff.map((e) => e.rolling), borderColor: C.blue, borderWidth: 3, pointRadius: 0, tension: 0.3 },
    ] }, options: { ...base, scales: axes(), plugins: { legend: { display: false } } } });

    $('race-sub').textContent = race ? `Based on your ${(race.basis.distance_m / TL.MI).toFixed(1)} mi run on ${shortDate(race.basis.start_local)}` : '';
    $('races').innerHTML = race ? `<table class="t"><thead><tr><th scope="col" style="width:34%">Distance</th><th scope="col" class="num" style="width:33%">Time</th><th scope="col" class="num" style="width:33%">Pace</th></tr></thead><tbody>
      ${race.rows.map((r) => `<tr><th scope="row">${r.label}</th><td class="num">${TL.fmtTime(r.seconds)}</td><td class="num muted">${TL.fmtPace(r.paceSecPerMile)}</td></tr>`).join('')}</tbody></table>` : empty('Needs a 3K+ run in the last 60 days.');

    const rs = TL.runs(d.activities).slice(-8).reverse();
    $('runs').innerHTML = rs.length ? `<table class="t" style="min-width:560px"><thead><tr>
      <th scope="col" style="width:14%">Date</th><th scope="col" style="width:26%">Run</th><th scope="col" class="num" style="width:14%">Miles</th>
      <th scope="col" class="num" style="width:16%">Pace</th><th scope="col" class="num" style="width:14%">Avg HR</th><th scope="col" class="num" style="width:16%">m/beat</th></tr></thead><tbody>
      ${rs.map((r) => { const mi = r.distance_m / TL.MI; return `<tr><td class="muted">${shortDate(r.start_local)}</td><th scope="row">${TL_escape(r.name || 'Run')}</th>
        <td class="num">${fmt(mi, 1)}</td><td class="num">${TL.fmtTime(r.duration_s / mi)}</td><td class="num">${fmt(r.avg_hr)}</td>
        <td class="num blue">${r.avg_hr && r.avg_speed_mps ? fmt((r.avg_speed_mps * 60) / r.avg_hr, 2) : '–'}</td></tr>`; }).join('')}</tbody></table>` : empty('No runs synced yet.');
  }

  window.TL_escape = (s) => escapeHTML(s);

  async function start() {
    try {
      const d = await load();
      const today = new Date();
      renderOverview(d, today);
      renderLifting(d, today);
      renderRunning(d, today);
    } catch (err) {
      $('overview').insertAdjacentHTML('afterbegin', `<div class="card orange">Couldn't load data: ${escapeHTML(err.message || err)}</div>`);
    }
  }

  if (new URLSearchParams(location.search).has('demo')) {
    $('gate').hidden = true; $('app').hidden = false; start();
  } else {
    requireAuth(start);
  }
})();
