import fs from 'node:fs';
import type { APIRoute } from 'astro';
import { getSessionFromRequest, verifyCsrfToken } from '../../../../lib/auth';
import { getStoragePaths, readProductsCatalog } from '../../../../lib/storage';
import {
  findMissingImages,
  findOrphanImages,
  listAllProductImages,
  pruneEmptyProductDirs,
  resolveSafeImageSrc,
} from '../../../../../scripts/photo-utils';

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

export const DELETE: APIRoute = async ({ request }) => {
  const session = getSessionFromRequest(request);
  if (!session) return json({ error: 'Unauthorized' }, 401);
  if (!verifyCsrfToken(session, request.headers.get('x-admin-csrf'))) {
    return json({ error: 'Invalid or missing CSRF token' }, 403);
  }

  try {
    const body = (await request.json()) as { src?: string; force?: boolean };
    if (typeof body?.src !== 'string') {
      return json({ error: 'Image src is required' }, 400);
    }

    const { publicDir } = getStoragePaths();
    const filePath = resolveSafeImageSrc(publicDir, body.src);
    const catalog = readProductsCatalog();
    const usedBy = catalog.products.filter((p) =>
      p.images.some((img) => img.src === body.src)
    );

    if (usedBy.length > 0 && !body.force) {
      return json(
        {
          error: `Image is currently used by: ${usedBy.map((p) => p.name).join(', ')}. Remove it from those products first.`,
          usedBy: usedBy.map((p) => p.id),
        },
        409
      );
    }

    if (!fs.existsSync(filePath)) {
      return json({ error: 'Image file not found' }, 404);
    }

    fs.unlinkSync(filePath);
    pruneEmptyProductDirs(publicDir);

    return json({
      ok: true,
      photos: listAllProductImages(publicDir),
      orphans: findOrphanImages(publicDir, catalog.products),
      missing: findMissingImages(publicDir, catalog.products),
    });
  } catch (err) {
    return json(
      { error: err instanceof Error ? err.message : 'Failed to delete photo' },
      400
    );
  }
};
