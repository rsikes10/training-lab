// Quick-log page: weight, reps and RPE per set, saved to Supabase.
(function () {
  const $ = (id) => document.getElementById(id);
  const today = TL.ymd(new Date());
  const RPES = [6, 7, 7.5, 8, 8.5, 9, 9.5, 10];
  const HINTS = { 6: '4+ reps left', 7: '3 reps left', 7.5: '2–3 left', 8: '2 reps left', 8.5: '1–2 left', 9: '1 rep left', 9.5: 'maybe 1 more', 10: 'nothing left' };
  let rpe = Number(localStorage.getItem('tl.rpe')) || 7;
  let todaysSets = [];

  function toast(msg) {
    const t = $('toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toast.timer); toast.timer = setTimeout(() => { t.hidden = true; }, 1800);
  }

  function renderRPE() {
    $('rpe').innerHTML = RPES.map((v) => `<button type="button" data-rpe="${v}" aria-pressed="${v === rpe}">${v}</button>`).join('');
    $('rpe-hint').textContent = HINTS[rpe] || '';
    updateLogLabel();
  }

  function updateLogLabel() {
    const w = Number($('weight').value), r = Number($('reps').value);
    const ex = $('exercise').value.trim();
    const n = todaysSets.filter((s) => s.exercise.toLowerCase() === ex.toLowerCase()).length + 1;
    $('log-btn').textContent = w > 0 && r > 0 ? `Log set ${n} · e1RM ${TL.e1rm(w, r)}` : 'Log set';
  }

  function renderSets() {
    const el = $('sets');
    if (!todaysSets.length) { el.innerHTML = '<div class="muted">No sets yet today.</div>'; updateLogLabel(); return; }
    const counters = {};
    el.innerHTML = todaysSets.map((s) => {
      counters[s.exercise] = (counters[s.exercise] || 0) + 1;
      return `<div class="setrow">
        <span class="n">${counters[s.exercise]}</span>
        <span class="w">${escapeHTML(s.exercise)} · ${s.weight_lb} x ${s.reps}</span>
        <span class="muted" style="font-size:13px">${s.rpe != null ? 'RPE ' + s.rpe : ''}</span>
        <button class="x" type="button" data-del="${s.id}" aria-label="Delete this set">×</button>
      </div>`;
    }).join('');
    updateLogLabel();
  }

  async function loadToday() {
    const { data, error } = await TL_SB.from('lift_sets').select('*').eq('workout_date', today).order('logged_at');
    if (error) { toast('Could not load sets'); return; }
    todaysSets = data;
    renderSets();
  }

  async function loadExerciseList() {
    const { data } = await TL_SB.from('lift_sets').select('exercise').order('logged_at', { ascending: false }).limit(1000);
    const used = [...new Set((data || []).map((r) => r.exercise))];
    const builtIn = Object.keys(TL.MUSCLES).map((k) => k.replace(/(^|[\s-])\w/g, (c) => c.toUpperCase()));
    const all = [...new Set([...used, ...builtIn])];
    $('exercise-list').innerHTML = all.map((e) => `<option value="${escapeHTML(e)}"></option>`).join('');
  }

  async function showLastTime() {
    const ex = $('exercise').value.trim();
    localStorage.setItem('tl.exercise', ex);
    updateLogLabel();
    if (!ex) { $('last').textContent = ''; return; }
    const { data } = await TL_SB.from('lift_sets').select('*').ilike('exercise', ex).lt('workout_date', today)
      .order('workout_date', { ascending: false }).limit(20);
    if (!data || !data.length) { $('last').textContent = 'First time logging this one.'; return; }
    const lastDate = data[0].workout_date;
    const best = data.filter((s) => s.workout_date === lastDate).sort((a, b) => TL.e1rm(b.weight_lb, b.reps) - TL.e1rm(a.weight_lb, a.reps))[0];
    $('last').textContent = `Last time (${lastDate}): ${best.weight_lb} x ${best.reps}${best.rpe != null ? ' @ RPE ' + best.rpe : ''} · e1RM ${TL.e1rm(best.weight_lb, best.reps)}`;
    if (!todaysSets.some((s) => s.exercise.toLowerCase() === ex.toLowerCase())) {
      $('weight').value = best.weight_lb; $('reps').value = best.reps; updateLogLabel();
    }
  }

  async function logSet() {
    const exercise = $('exercise').value.trim();
    const weight_lb = Number($('weight').value), reps = Math.round(Number($('reps').value));
    if (!exercise) { toast('Pick an exercise first'); $('exercise').focus(); return; }
    if (!(weight_lb >= 0) || !(reps >= 1)) { toast('Check weight and reps'); return; }
    const set_number = todaysSets.filter((s) => s.exercise.toLowerCase() === exercise.toLowerCase()).length + 1;
    const row = { workout_date: today, session_name: $('session').value.trim() || null, exercise, set_number, weight_lb, reps, rpe };
    $('log-btn').disabled = true;
    const { data, error } = await TL_SB.from('lift_sets').insert(row).select().single();
    $('log-btn').disabled = false;
    if (error) { toast('Not saved: ' + error.message); return; }
    todaysSets.push(data);
    renderSets();
    toast(`Set ${set_number} logged`);
  }

  async function deleteSet(id) {
    if (!confirm('Delete this set?')) return;
    const { error } = await TL_SB.from('lift_sets').delete().eq('id', id);
    if (error) { toast('Not deleted: ' + error.message); return; }
    todaysSets = todaysSets.filter((s) => String(s.id) !== String(id));
    renderSets();
  }

  requireAuth(async () => {
    $('today').textContent = new Date().toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
    $('session').value = localStorage.getItem('tl.session.' + today) || '';
    $('exercise').value = localStorage.getItem('tl.exercise') || '';
    $('session').addEventListener('input', () => localStorage.setItem('tl.session.' + today, $('session').value));
    $('exercise').addEventListener('change', showLastTime);
    $('weight').addEventListener('input', updateLogLabel);
    $('reps').addEventListener('input', updateLogLabel);
    document.addEventListener('click', (e) => {
      const step = e.target.closest('[data-step]');
      if (step) {
        const [field, delta] = step.dataset.step.split(':');
        const input = $(field);
        input.value = Math.max(field === 'reps' ? 1 : 0, (Number(input.value) || 0) + Number(delta));
        updateLogLabel();
      }
      const r = e.target.closest('[data-rpe]');
      if (r) { rpe = Number(r.dataset.rpe); localStorage.setItem('tl.rpe', rpe); renderRPE(); }
      const del = e.target.closest('[data-del]');
      if (del) deleteSet(del.dataset.del);
    });
    $('log-btn').addEventListener('click', logSet);
    renderRPE();
    await loadToday();
    loadExerciseList();
    showLastTime();
  });
})();
