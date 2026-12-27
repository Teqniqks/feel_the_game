import crypto from 'node:crypto';
import { defineMiddleware } from 'astro:middleware';
import { isHttpsRequest } from './lib/auth';

export const onRequest = defineMiddleware(async (context, next) => {
  const { request, url } = context;
  const nonce = crypto.randomBytes(16).toString('base64');
  context.locals.cspNonce = nonce;
  context.locals.adminSession = null;

  const isAdminPage = url.pathname === '/admin' || url.pathname.startsWith('/admin/');
  const isAdminApi = url.pathname.startsWith('/api/admin/');

  // Fetch Metadata + Origin isolation BEFORE authentication checks to avoid timing leaks
  if (isAdminApi) {
    const fetchSite = request.headers.get('sec-fetch-site');
    if (fetchSite === 'cross-site') {
      return new Response(JSON.stringify({ error: 'Cross-site request blocked' }), {
        status: 403,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          Vary: 'Sec-Fetch-Dest, Sec-Fetch-Mode, Sec-Fetch-Site',
          'Cache-Control': 'no-store',
        },
      });
    }

    const isMutation =
      request.method === 'POST' ||
      request.method === 'PUT' ||
      request.method === 'DELETE' ||
      request.method === 'PATCH';

    if (isMutation) {
      const origin = request.headers.get('origin');
      if (origin) {
        const expectedHost = request.headers.get('x-forwarded-host') || request.headers.get('host');
        let originHost = '';
        try {
          originHost = new URL(origin).host;
        } catch {
          originHost = '';
        }
        if (!expectedHost || originHost.toLowerCase() !== expectedHost.toLowerCase()) {
          return new Response(JSON.stringify({ error: 'Origin mismatch' }), {
            status: 403,
            headers: {
              'Content-Type': 'application/json; charset=utf-8',
              Vary: 'Sec-Fetch-Dest, Sec-Fetch-Mode, Sec-Fetch-Site',
              'Cache-Control': 'no-store',
            },
          });
        }
      }
    }
  }

  const response = await next();
  const headers = new Headers(response.headers);
  const https = isHttpsRequest(request);
  const contentType = headers.get('content-type') || '';

  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Frame-Options', 'DENY');
  headers.set(
    'Permissions-Policy',
    'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()'
  );
  headers.set('Cross-Origin-Resource-Policy', 'same-origin');

  if (isAdminApi) {
    headers.set('Vary', 'Sec-Fetch-Dest, Sec-Fetch-Mode, Sec-Fetch-Site');
  }

  if (isAdminPage || isAdminApi) {
    headers.set('Referrer-Policy', 'no-referrer');
    headers.set('Cross-Origin-Opener-Policy', 'same-origin');
    headers.set('Cache-Control', 'no-store');
    headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
  } else {
    headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
    headers.set('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  }

  if (https) {
    headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  if (contentType.includes('text/html') && !import.meta.env.DEV) {
    const cspParts = [
      "default-src 'none'",
      `script-src 'self' 'nonce-${nonce}'`,
      "style-src 'self'",
      "font-src 'self'",
      "img-src 'self' blob:",
      "connect-src 'self'",
      "manifest-src 'self'",
      "object-src 'none'",
      "base-uri 'none'",
      "frame-ancestors 'none'",
      "form-action 'self'",
    ];
    if (https) cspParts.push('upgrade-insecure-requests');
    headers.set('Content-Security-Policy', cspParts.join('; '));
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
});
