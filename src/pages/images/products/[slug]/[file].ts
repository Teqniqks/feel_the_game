import fs from 'node:fs';
import type { APIRoute } from 'astro';
import { getStoragePaths } from '../../../../lib/storage';
import { resolveSafeProductImagePath } from '../../../../../scripts/photo-utils';

export const GET: APIRoute = async ({ params }) => {
  const slug = params.slug ?? '';
  const file = params.file ?? '';

  try {
    const { publicDir } = getStoragePaths();
    const filePath = resolveSafeProductImagePath(publicDir, slug, file);
    if (!fs.existsSync(filePath)) {
      return new Response('Not found', { status: 404 });
    }
    const bytes = fs.readFileSync(filePath);
    return new Response(bytes, {
      status: 200,
      headers: {
        'Content-Type': 'image/webp',
        'Cache-Control': 'public, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
        'Cross-Origin-Resource-Policy': 'same-origin',
      },
    });
  } catch {
    return new Response('Invalid image path', { status: 400 });
  }
};
