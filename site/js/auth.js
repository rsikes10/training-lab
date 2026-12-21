// Supabase client + sign-in gate shared by every page.
(function () {
  const cfg = window.TL_CONFIG;
  const configured = cfg && !/YOUR-/.test(cfg.supabaseUrl + cfg.supabaseAnonKey);
  const sb = configured ? window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey) : null;
  window.TL_SB = sb;

  window.escapeHTML = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function card(html) {
    const el = document.getElementById('gate');
    el.innerHTML = `<div class="gate-card">${html}</div>`;
    el.hidden = false;
    document.getElementById('app').hidden = true;
    return el;
  }

  // Calls onReady(user) once signed in; otherwise shows the sign-in card.
  window.requireAuth = async function (onReady) {
    if (!sb) {
      card(`<h1>Almost there</h1><p class="muted">Add your Supabase URL and anon key to <code>site/js/config.js</code>. See README.md &gt; Setup.</p>`);
      return;
    }
    const { data } = await sb.auth.getSession();
    if (data.session) {
      document.getElementById('gate').hidden = true;
      document.getElementById('app').hidden = false;
      onReady(data.session.user);
      return;
    }
    const el = card(`
      <h1>Training<span class="lime">Lab</span></h1>
      <p class="muted">Private. Sign in with the email you added in Supabase and we'll send you a link.</p>
      <form id="signin">
        <label for="email">Email</label>
        <input id="email" type="email" autocomplete="email" required>
        <button class="btn btn-primary" type="submit">Email me a sign-in link</button>
      </form>
      <p id="signin-msg" class="muted" role="status"></p>`);
    el.querySelector('#signin').addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = el.querySelector('#email').value.trim();
      const msg = el.querySelector('#signin-msg');
      msg.textContent = 'Sending…';
      const { error } = await sb.auth.signInWithOtp({
        email,
        options: { emailRedirectTo: location.origin + location.pathname, shouldCreateUser: false },
      });
      msg.textContent = error ? `Couldn't send: ${error.message}` : 'Check your email for the sign-in link.';
    });
    sb.auth.onAuthStateChange((_evt, session) => { if (session) location.reload(); });
  };

  window.signOut = async () => { if (sb) await sb.auth.signOut(); location.reload(); };
})();
