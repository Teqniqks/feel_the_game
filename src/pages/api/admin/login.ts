import type { APIRoute } from 'astro';
import {
  buildSessionCookieHeader,
  createSessionToken,
  loadAuthConfig,
  verifyAdminCredentials,
} from '../../../lib/auth';
import {
  checkLoginRateLimit,
  clearLoginFailures,
  getClientIp,
  recordFailedLogin,
} from '../../../lib/rate-limit';

function json(data: unknown, status: number, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...headers,
    },
  });
}

function redirect(location: string, headers?: Record<string, string>): Response {
  return new Response(null, {
    status: 303,
    headers: {
      Location: location,
      'Cache-Control': 'no-store',
      ...headers,
    },
  });
}

export const POST: APIRoute = async ({ request }) => {
  const contentType = (request.headers.get('content-type') || '').toLowerCase();
  const accept = (request.headers.get('accept') || '').toLowerCase();
  const wantsJson =
    contentType.includes('application/json') || accept.includes('application/json');

  const config = loadAuthConfig();
  if (!config.isConfigured) {
    if (!wantsJson) return redirect('/admin?error=unconfigured');
    return json(
      {
        error:
          'Admin authentication is not configured yet. Run "bun run admin:setup" on the server and restart.',
      },
      503
    );
  }

  const clientIp = getClientIp(request);
  const rate = checkLoginRateLimit(clientIp);
  if (!rate.allowed) {
    if (!wantsJson) {
      return redirect('/admin?error=locked', {
        'Retry-After': String(rate.retryAfterSeconds),
      });
    }
    return json(
      {
        error: `Too many failed sign-in attempts. Try again in ${Math.ceil(rate.retryAfterSeconds / 60)} minute(s).`,
      },
      429,
      { 'Retry-After': String(rate.retryAfterSeconds) }
    );
  }

  let username = '';
  let password = '';
  let totp = '';

  try {
    if (contentType.includes('application/json')) {
      const body = (await request.json()) as {
        username?: unknown;
        password?: unknown;
        totp?: unknown;
      };
      username = typeof body.username === 'string' ? body.username : '';
      password = typeof body.password === 'string' ? body.password : '';
      totp = typeof body.totp === 'string' ? body.totp : '';
    } else {
      const form = await request.formData();
      const u = form.get('username');
      const p = form.get('password');
      const t = form.get('totp');
      username = typeof u === 'string' ? u : '';
      password = typeof p === 'string' ? p : '';
      totp = typeof t === 'string' ? t : '';
    }
  } catch {
    if (!wantsJson) return redirect('/admin?error=invalid');
    return json({ error: 'Invalid login request body.' }, 400);
  }

  const ok = verifyAdminCredentials(config, { username, password, totp });
  if (!ok) {
    recordFailedLogin(clientIp);
    // Small uniform delay to slow down automated guessing
    await new Promise((r) => setTimeout(r, 250));
    const after = checkLoginRateLimit(clientIp);
    if (!wantsJson) return redirect('/admin?error=invalid');
    return json(
      {
        error: config.totpEnabled
          ? 'Invalid username, password, or authenticator code.'
          : 'Invalid username or password.',
        remainingAttempts: after.remaining,
      },
      401
    );
  }

  clearLoginFailures(clientIp);
  const { token, session } = createSessionToken(config.username, config.sessionSecret);
  const cookie = buildSessionCookieHeader(request, token);

  if (!wantsJson) {
    return redirect('/admin', { 'Set-Cookie': cookie });
  }

  return json(
    {
      ok: true,
      username: session.usr,
      totpEnabled: config.totpEnabled,
    },
    200,
    { 'Set-Cookie': cookie }
  );
};
