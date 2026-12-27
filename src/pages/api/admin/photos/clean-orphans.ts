import fs from 'node:fs';
import type { APIRoute } from 'astro';
import { getSessionFromRequest, verifyCsrfToken } from '../../../../lib/auth';
import { getStoragePaths, readProductsCatalog } from '../../../../lib/storage';
import {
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

export const POST: APIRoute = async ({ request }) => {
  const session = getSessionFromRequest(request);
  if (!session) return json({ error: 'Unauthorized' }, 401);
  if (!verifyCsrfToken(session, request.headers.get('x-admin-csrf'))) {
    return json({ error: 'Invalid or missing CSRF token' }, 403);
  }

  const { publicDir } = getStoragePaths();
  const catalog = readProductsCatalog();
  const orphans = findOrphanImages(publicDir, catalog.products);
  const deleted: string[] = [];

  for (const src of orphans) {
    try {
      const filePath = resolveSafeImageSrc(publicDir, src);
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
        deleted.push(src);
      }
    } catch {
      // skip unsafe path
    }
  }

  pruneEmptyProductDirs(publicDir);

  return json({
    ok: true,
    deleted,
    photos: listAllProductImages(publicDir),
    orphans: findOrphanImages(publicDir, catalog.products),
  });
};
