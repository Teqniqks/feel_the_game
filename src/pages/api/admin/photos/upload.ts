import path from 'node:path';
import type { APIRoute } from 'astro';
import { getSessionFromRequest, verifyCsrfToken } from '../../../../lib/auth';
import { getStoragePaths, readProductsCatalog } from '../../../../lib/storage';
import {
  MAX_IMAGE_UPLOAD_BYTES,
  findOrphanImages,
  listAllProductImages,
  processAndSaveImage,
  sanitizeSlug,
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

  try {
    const form = await request.formData();
    const slugRaw = form.get('slug');
    const file = form.get('file');
    const nameRaw = form.get('name');

    if (typeof slugRaw !== 'string' || !slugRaw.trim()) {
      return json({ error: 'Product slug is required' }, 400);
    }
    if (!(file instanceof File)) {
      return json({ error: 'Image file is required' }, 400);
    }
    if (file.size === 0 || file.size > MAX_IMAGE_UPLOAD_BYTES) {
      return json(
        {
          error: `Image size must be between 1 byte and ${MAX_IMAGE_UPLOAD_BYTES / (1024 * 1024)} MB`,
        },
        400
      );
    }

    const slug = sanitizeSlug(slugRaw);
    const baseName =
      typeof nameRaw === 'string' && nameRaw.trim()
        ? nameRaw.trim()
        : path.basename(file.name || 'photo', path.extname(file.name || ''));

    const { publicDir } = getStoragePaths();
    const buffer = new Uint8Array(await file.arrayBuffer());
    const saved = await processAndSaveImage(buffer, {
      publicDir,
      slug,
      baseName,
      overwrite: false,
    });

    const catalog = readProductsCatalog();
    return json({
      ok: true,
      image: {
        src: saved.src,
        width: saved.width,
        height: saved.height,
        bytes: saved.bytes,
      },
      photos: listAllProductImages(publicDir),
      orphans: findOrphanImages(publicDir, catalog.products),
    });
  } catch (err) {
    return json(
      { error: err instanceof Error ? err.message : 'Photo upload failed' },
      400
    );
  }
};
