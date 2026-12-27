import type { APIRoute } from 'astro';
import { ProductsCatalogSchema } from '../../../schemas/catalog';
import { getSessionFromRequest, verifyCsrfToken } from '../../../lib/auth';
import { getStoragePaths, writeProductsCatalog } from '../../../lib/storage';
import {
  findMissingImages,
  findOrphanImages,
  listAllProductImages,
} from '../../../../scripts/photo-utils';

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
    const parsed = ProductsCatalogSchema.safeParse(body);
    if (!parsed.success) {
      return json({ error: 'Validation failed', issues: parsed.error.issues }, 400);
    }

    const { publicDir } = getStoragePaths();
    const missing = findMissingImages(publicDir, parsed.data.products);
    if (missing.length > 0) {
      return json(
        {
          error: 'One or more referenced product image files do not exist on disk.',
          missing,
        },
        400
      );
    }

    const saved = writeProductsCatalog(parsed.data);
    return json({
      ok: true,
      products: saved,
      photos: listAllProductImages(publicDir),
      orphans: findOrphanImages(publicDir, saved.products),
      missing: findMissingImages(publicDir, saved.products),
    });
  } catch (err) {
    return json(
      { error: err instanceof Error ? err.message : 'Invalid JSON payload' },
      400
    );
  }
};
