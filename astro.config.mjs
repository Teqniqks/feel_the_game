import node from '@astrojs/node';
import { defineConfig } from 'astro/config';

export default defineConfig({
  output: 'server',
  adapter: node({
    mode: 'standalone',
  }),
  build: {
    inlineStylesheets: 'never',
  },
  // Fetch Metadata + Origin + X-Admin-CSRF checks are enforced explicitly in src/middleware.ts
  // and every /api/admin/* route (works accurately behind HTTPS reverse proxies too).
  security: {
    checkOrigin: false,
  },
});
