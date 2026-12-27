(() => {
  const form = document.getElementById('admin-login-form');
  const usernameInput = document.getElementById('login-username');
  const passwordInput = document.getElementById('login-password');
  const totpInput = document.getElementById('login-totp');
  const togglePwBtn = document.getElementById('toggle-pw-btn');
  const errorEl = document.getElementById('login-error');
  const submitBtn = document.getElementById('login-submit');

  if (togglePwBtn && passwordInput) {
    togglePwBtn.addEventListener('click', () => {
      const showing = passwordInput.type === 'text';
      passwordInput.type = showing ? 'password' : 'text';
      togglePwBtn.setAttribute('aria-pressed', showing ? 'false' : 'true');
      togglePwBtn.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
      togglePwBtn.textContent = showing ? 'Show' : 'Hide';
    });
  }

  function showError(msg) {
    if (!errorEl) return;
    errorEl.textContent = msg;
    errorEl.hidden = false;
  }

  if (!form) return;

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (errorEl) {
      errorEl.textContent = '';
      errorEl.hidden = true;
    }

    const username = (usernameInput?.value || '').trim();
    const password = passwordInput?.value || '';
    const totp = (totpInput?.value || '').trim();

    if (!username || !password) {
      showError('Please enter both username and password.');
      (!username ? usernameInput : passwordInput)?.focus();
      return;
    }

    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Signing in…';
    }

    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ username, password, totp }),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        showError(data.error || `Sign-in failed (${res.status})`);
        if (passwordInput) passwordInput.value = '';
        passwordInput?.focus();
        return;
      }

      window.location.replace('/admin');
    } catch {
      showError('Network error. Please try again.');
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Sign In to Admin Panel';
      }
    }
  });
})();
