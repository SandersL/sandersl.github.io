'use strict';

(() => {
  const api = 'https://187.124.55.107';
  const storageKey = 'task-hub-session';
  const accountKey = 'task-hub-account';
  let account = '';
  const login = document.getElementById('portal-login');
  const dashboard = document.querySelector('.layout');
  const form = document.getElementById('portal-login-form');
  const error = document.getElementById('portal-login-error');
  const labels = { projects:'projects', today: 'today', chat: 'chat', habits: 'habits', analytics: 'analytics', tasks: 'tasks', documents: 'documents', queue: 'queued', running: 'running', history: 'history', agents: 'agents', activity: 'activity' };
  const page = location.pathname.split('/')[1];
  let token = '';
  try { account = sessionStorage.getItem(accountKey) || ''; token = sessionStorage.getItem(storageKey) || ''; } catch { /* The current page can still use an in-memory session. */ }
  if (!account || !/^[a-f0-9]{64}$/.test(token)) token = '';
  let start;
  const ready = new Promise(resolve => { start = resolve; });

  function showDashboard() {
    login.hidden = true;
    dashboard.hidden = false;
    start();
  }
  function send(path, options = {}) {
    const headers = new Headers(options.headers);
    if (token) headers.set('Authorization', `Bearer ${token}`);
    return fetch(api + path, { ...options, headers, credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', cache: 'no-store' });
  }
  function end() {
    token = '';
    try { sessionStorage.removeItem(storageKey); sessionStorage.removeItem(accountKey); } catch { /* An in-memory session is already cleared. */ }
    dashboard.hidden = true;
    location.reload();
  }

  window.taskHubPortal = { get account() { return account; }, fetch: send, ready, end, view: Object.hasOwn(labels, page) ? labels[page] : '' };
  if (token) showDashboard();
  form.addEventListener('submit', async event => {
    event.preventDefault();
    error.hidden = true;
    const submit = form.querySelector('button');
    submit.disabled = true;
    try {
      const { username, password } = Object.fromEntries(new FormData(form));
      const result = await send('/api/session', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password }) });
      const payload = await result.json();
      if (!result.ok) throw new Error(payload.error || 'Sign-in failed. Try again.');
      if (!/^[a-f0-9]{64}$/.test(payload.token)) throw new Error('The dashboard did not return a valid session.');
      token = payload.token;
      account = username.trim();
      try { sessionStorage.setItem(accountKey, account); sessionStorage.setItem(storageKey, token); } catch { /* The current page can still use the session. */ }
      form.reset();
      showDashboard();
    } catch (failure) {
      error.textContent = failure instanceof TypeError ? 'Could not connect to Task Hub. Try again in a moment.' : failure.message;
      error.hidden = false;
    } finally {
      submit.disabled = false;
    }
  });
})();
