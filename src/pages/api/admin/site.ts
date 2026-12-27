import type { APIRoute } from 'astro';
import { SiteConfigSchema } from '../../../schemas/catalog';
import { getSessionFromRequest, verifyCsrfToken } from '../../../lib/auth';
import { writeSiteConfig } from '../../../lib/storage';

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

export const PUT: APIRoute = async ({ request }) => {
  const session = getSessionFromRequest(request);
  if (!session) return json({ error: 'Unauthorized' }, 401);
  if (!verifyCsrfToken(session, request.headers.get('x-admin-csrf'))) {
    return json({ error: 'Invalid or missing CSRF token' }, 403);
  }

  try {
    const body = await request.json();
    const parsed = SiteConfigSchema.safeParse(body);
    if (!parsed.success) {
      return json({ error: 'Validation failed', issues: parsed.error.issues }, 400);
    }
    const saved = writeSiteConfig(parsed.data);
    return json({ ok: true, site: saved });
  } catch (err) {
    return json(
      { error: err instanceof Error ? err.message : 'Invalid JSON payload' },
      400
    );
  }
};
