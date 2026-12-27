import type { APIRoute } from 'astro';
import { CATEGORY_META } from '../../../schemas/catalog';
import { getSessionFromRequest, loadAuthConfig } from '../../../lib/auth';
import { getStoragePaths, readProductsCatalog, readSiteConfig } from '../../../lib/storage';
import {
  findMissingImages,
  findOrphanImages,
  listAllProductImages,
} from '../../../../scripts/photo-utils';

export const GET: APIRoute = async ({ request }) => {
  const session = getSessionFromRequest(request);
  if (!session) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    });
  }

  try {
    const config = loadAuthConfig();
    const { publicDir } = getStoragePaths();
    const site = readSiteConfig();
    const products = readProductsCatalog();
    const photos = listAllProductImages(publicDir);
    const orphans = findOrphanImages(publicDir, products.products);
    const missing = findMissingImages(publicDir, products.products);

    return new Response(
      JSON.stringify({
        csrfToken: session.csrf,
        username: session.usr,
        totpEnabled: config.totpEnabled,
        categories: CATEGORY_META,
        site,
        products,
        photos,
        orphans,
        missing,
      }),
      {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({
        error: err instanceof Error ? err.message : 'Failed to load catalog',
      }),
      {
        status: 500,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      }
    );
  }
};
