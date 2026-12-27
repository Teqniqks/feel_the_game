import type { APIRoute } from 'astro';
import {
  buildClearSessionCookieHeaders,
  getSessionFromRequest,
  revokeSession,
  verifyCsrfToken,
} from '../../../lib/auth';

export const POST: APIRoute = async ({ request }) => {
  const session = getSessionFromRequest(request);
  if (session) {
    const csrf = request.headers.get('x-admin-csrf');
    if (!verifyCsrfToken(session, csrf)) {
      return new Response(JSON.stringify({ error: 'Invalid or missing CSRF token' }), {
        status: 403,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      });
    }
    revokeSession(session);
  }

  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Clear-Site-Data': '"cookies", "storage", "cache"',
  });
  for (const cookie of buildClearSessionCookieHeaders()) {
    headers.append('Set-Cookie', cookie);
  }

  return new Response(JSON.stringify({ ok: true }), { status: 200, headers });
};
