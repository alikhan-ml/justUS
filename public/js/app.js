(function () {
  'use strict';

  // ---------- helpers ----------
  var $ = function (id) { return document.getElementById(id); };
  var csrf = null;

  function store(key, val) { try { if (val === undefined) return sessionStorage.getItem(key); sessionStorage.setItem(key, val); } catch (e) { return null; } }

  function getCsrf(force) {
    if (csrf && !force) return Promise.resolve(csrf);
    return fetch('/api/csrf', { credentials: 'same-origin' })
      .then(function (r) { return r.json(); })
      .then(function (d) { csrf = d.csrfToken; return csrf; });
  }

  function api(path, data, retried) {
    return getCsrf().then(function (token) {
      return fetch('/api/' + path, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': token },
        body: JSON.stringify(data || {}),
      }).then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (j) {
          if (r.status === 403 && !retried && !j.needsVerification) {
            csrf = null;
            return getCsrf(true).then(function () { return api(path, data, true); });
          }
          return { status: r.status, ok: r.ok, data: j };
        });
      });
    });
  }

  function show(kind, text) {
    var m = $('msg');
    if (!m) return;
    m.className = 'msg show ' + kind;
    m.textContent = text; // textContent only: never inject HTML
  }
  function clearMsg() { var m = $('msg'); if (m) m.className = 'msg'; }

  function busy(form, on) {
    var b = form.querySelector('button.primary');
    if (b) b.disabled = on;
  }

  function submitForm(form, handler) {
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      clearMsg();
      busy(form, true);
      Promise.resolve(handler())
        .catch(function () { show('error', 'Could not connect to the server. Check your internet.'); })
        .then(function () { busy(form, false); });
    });
  }

  function val(id) { return $(id) ? $(id).value : ''; }

  // show/hide password
  document.querySelectorAll('[data-toggle]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var input = $(btn.getAttribute('data-toggle'));
      var hidden = input.type === 'password';
      input.type = hidden ? 'text' : 'password';
      input.classList.toggle('pw-visible', hidden);
      btn.textContent = hidden ? 'Hide' : 'Show';
    });
  });

  // ---------- password strength meter (hint only; the server decides) ----------
  function setupMeter() {
    var pw = $('password');
    var bar = $('meterBar');
    if (!pw || !bar) return;
    var items = {};
    document.querySelectorAll('#rules li').forEach(function (li) { items[li.getAttribute('data-rule')] = li; });
    pw.addEventListener('input', function () {
      var v = pw.value;
      var checks = {
        len: v.length >= 10,
        lower: /[a-z]/.test(v),
        upper: /[A-Z]/.test(v),
        digit: /[0-9]/.test(v),
        symbol: /[^A-Za-z0-9]/.test(v),
      };
      var n = 0;
      Object.keys(checks).forEach(function (k) {
        if (checks[k]) n++;
        items[k].classList.toggle('met', checks[k]);
      });
      var pct = v.length === 0 ? 0 : (n / 5) * 100;
      bar.style.width = pct + '%';
      bar.style.background = n <= 2 ? 'var(--bad)' : n < 5 ? 'var(--warn)' : 'var(--ok)';
    });
  }

  function markInvalid(field) {
    ['username', 'email', 'password', 'confirmPassword', 'code'].forEach(function (id) {
      if ($(id)) $(id).classList.toggle('invalid', id === field);
    });
  }

  // resend button with 60s countdown
  function setupResend(purpose) {
    var btn = $('resend');
    if (!btn) return;
    var timer = null;
    function cooldown(sec) {
      btn.disabled = true;
      var left = sec;
      btn.textContent = 'Resend (' + left + 's)';
      clearInterval(timer);
      timer = setInterval(function () {
        left--;
        if (left <= 0) { clearInterval(timer); btn.disabled = false; btn.textContent = 'Resend'; }
        else btn.textContent = 'Resend (' + left + 's)';
      }, 1000);
    }
    cooldown(60);
    btn.addEventListener('click', function () {
      clearMsg();
      api('resend-otp', { email: val('email'), purpose: purpose }).then(function (r) {
        if (r.status === 429) return show('error', r.data.error);
        show('ok', 'If this email is valid, a new code has been sent.');
        cooldown(60);
      }).catch(function () { show('error', 'Could not connect to the server.'); });
    });
  }

  // ---------- pages ----------
  var pages = {
    login: function () {
      var q = new URLSearchParams(location.search);
      if (q.get('verified')) show('ok', 'Email verified. You can now log in.');
      if (q.get('reset')) show('ok', 'Password changed. Log in with your new password.');
      submitForm($('form'), function () {
        return api('login', { username: val('username'), password: val('password') }).then(function (r) {
          if (r.ok) { location.href = '/'; return; }
          if (r.data.needsVerification) {
            store('justus_email', r.data.email);
            location.href = '/verify';
            return;
          }
          show('error', r.data.error || 'Could not log in.');
        });
      });
    },

    register: function () {
      setupMeter();
      submitForm($('form'), function () {
        markInvalid(null);
        return api('register', {
          username: val('username'), email: val('email'),
          password: val('password'), confirmPassword: val('confirmPassword'),
        }).then(function (r) {
          if (r.ok) { store('justus_email', r.data.email); location.href = '/verify'; return; }
          markInvalid(r.data.field);
          var msg = r.data.error || 'Could not register.';
          if (r.data.problems && r.data.problems.length > 1) msg = r.data.problems.join(' ');
          show('error', msg);
        });
      });
    },

    verify: function () {
      var email = store('justus_email');
      if (email) { $('email').value = email; $('sentTo').textContent = 'A 6-digit code has been sent to ' + email + '.'; }
      setupResend('verify');
      submitForm($('form'), function () {
        return api('verify-email', { email: val('email'), code: val('code').trim() }).then(function (r) {
          if (r.ok) { location.href = '/login?verified=1'; return; }
          show('error', r.data.error || 'Could not verify.');
        });
      });
    },

    forgot: function () {
      submitForm($('form'), function () {
        return api('forgot', { email: val('email') }).then(function (r) {
          if (r.ok) { store('justus_email', val('email').trim().toLowerCase()); location.href = '/reset'; return; }
          show('error', r.data.error || 'Request could not be completed.');
        });
      });
    },

    reset: function () {
      var email = store('justus_email');
      if (email) $('email').value = email;
      setupMeter();
      setupResend('reset');
      submitForm($('form'), function () {
        markInvalid(null);
        return api('reset', {
          email: val('email'), code: val('code').trim(),
          password: val('password'), confirmPassword: val('confirmPassword'),
        }).then(function (r) {
          if (r.ok) { location.href = '/login?reset=1'; return; }
          markInvalid(r.data.field);
          show('error', r.data.error || 'Could not change password.');
        });
      });
    },

    home: function () {
      fetch('/api/me', { credentials: 'same-origin' }).then(function (r) {
        if (r.status === 401) { location.href = '/login'; return null; }
        return r.json();
      }).then(function (d) {
        if (d && d.user) $('hello').textContent = 'Welcome, ' + d.user.username;
      });
      $('logout').addEventListener('click', function () {
        api('logout', {}).then(function () { location.href = '/login'; })
          .catch(function () { show('error', 'Logout failed, please try again.'); });
      });
    },
  };
  
    // Share the API helper with friends.js and chat.js
  window.JustUs = { api: api };

  var page = document.body.getAttribute('data-page');
  if (pages[page]) pages[page]();
})();