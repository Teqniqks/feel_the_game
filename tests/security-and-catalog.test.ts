import { describe, expect, it } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import {
  CATEGORY_IDS,
  ProductSchema,
  ProductsCatalogSchema,
  SafeImagePathSchema,
  SiteConfigSchema,
} from '../src/schemas/catalog';
import {
  buildCartOrderMessage,
  buildQuickOrderMessage,
  buildWhatsAppUrl,
  formatMoney,
  sanitizeText,
} from '../src/scripts/whatsapp';
import {
  detectImageFormat,
  findMissingImages,
  findOrphanImages,
  resolveSafeImageSrc,
} from '../scripts/photo-utils';
import {
  createSessionToken,
  hashPassword,
  loadAuthConfig,
  revokeSession,
  verifyAdminCredentials,
  verifyCsrfToken,
  verifyPassword,
  verifySessionToken,
} from '../src/lib/auth';
import {
  buildOtpAuthUri,
  generateBase32Secret,
  generateTotpCode,
  verifyTotpCode,
} from '../src/lib/totp';
import {
  checkLoginRateLimit,
  clearLoginFailures,
  recordFailedLogin,
} from '../src/lib/rate-limit';

const rootDir = path.resolve(import.meta.dir, '..');
const publicDir = path.join(rootDir, 'public');
const siteRaw = JSON.parse(
  fs.readFileSync(path.join(rootDir, 'src', 'data', 'site.json'), 'utf8')
);
const productsRaw = JSON.parse(
  fs.readFileSync(path.join(rootDir, 'src', 'data', 'products.json'), 'utf8')
);

describe('Catalog Schemas & Seed Data', () => {
  it('validates site.json and confirms WhatsApp number is 94776691965', () => {
    const site = SiteConfigSchema.parse(siteRaw);
    expect(site.whatsappNumber).toBe('94776691965');
    expect(site.offer.enabled).toBe(true);
  });

  it('validates products.json across all 5 sports categories with zero missing/orphan photos', () => {
    const catalog = ProductsCatalogSchema.parse(productsRaw);
    expect(catalog.products.length).toBeGreaterThanOrEqual(12);

    const presentCategories = new Set(catalog.products.map((p) => p.category));
    for (const cat of CATEGORY_IDS) {
      expect(presentCategories.has(cat)).toBe(true);
    }

    expect(findMissingImages(publicDir, catalog.products)).toEqual([]);
    expect(findOrphanImages(publicDir, catalog.products)).toEqual([]);

    for (const product of catalog.products) {
      for (const img of product.images) {
        const fp = resolveSafeImageSrc(publicDir, img.src);
        const bytes = new Uint8Array(fs.readFileSync(fp));
        expect(detectImageFormat(bytes)).toBe('webp');
      }
    }
  });

  it('rejects unsafe image paths and SVG files', () => {
    expect(SafeImagePathSchema.safeParse('/images/products/../../etc/passwd.webp').success).toBe(false);
    expect(SafeImagePathSchema.safeParse('/images/products/test/shell.svg').success).toBe(false);
    expect(SafeImagePathSchema.safeParse('https://evil.example/a.webp').success).toBe(false);
    expect(SafeImagePathSchema.safeParse('javascript:alert(1)').success).toBe(false);
    expect(SafeImagePathSchema.safeParse('/images/products/apex-tee/main.webp').success).toBe(true);
  });

  it('rejects invalid prices, compareAtPrice <= price, and invalid categories', () => {
    const base = {
      id: 'valid-item',
      name: 'Valid Item',
      category: 't-shirt',
      collection: 'Pro Training',
      subtitle: 'Short subtitle',
      description: 'Long enough valid description text.',
      fabric: '100% Polyester',
      fit: 'Athletic Fit',
      price: 3000,
      sizes: ['M', 'L'],
      colors: ['Black'],
      featured: false,
      inStock: true,
      images: [
        {
          src: '/images/products/valid-item/main.webp',
          alt: 'Valid product image',
          width: 800,
          height: 1000,
        },
      ],
    };

    expect(ProductSchema.safeParse(base).success).toBe(true);
    expect(ProductSchema.safeParse({ ...base, price: -500 }).success).toBe(false);
    expect(ProductSchema.safeParse({ ...base, compareAtPrice: 2900 }).success).toBe(false);
    expect(ProductSchema.safeParse({ ...base, category: 'hoodies' }).success).toBe(false);
  });
});

describe('WhatsApp Ordering Utility', () => {
  it('builds safe wa.me links targeting 94776691965', () => {
    const url = buildWhatsAppUrl('94776691965', 'Hello\u0000 world!');
    expect(url.startsWith('https://wa.me/94776691965?text=')).toBe(true);
    expect(url).not.toContain('%00');
  });

  it('rejects malformed WhatsApp phone numbers', () => {
    expect(() => buildWhatsAppUrl('abc', 'Hi')).toThrow();
    expect(() => buildWhatsAppUrl('1234', 'Hi')).toThrow();
  });

  it('formats quick and cart order messages with accurate totals', () => {
    const site = SiteConfigSchema.parse(siteRaw);
    const catalog = ProductsCatalogSchema.parse(productsRaw);
    const first = catalog.products[0];
    const second = catalog.products[3];

    const quickMsg = buildQuickOrderMessage(site, first, 'L');
    expect(quickMsg).toContain(first.name);
    expect(quickMsg).toContain('Size: L');
    expect(quickMsg).toContain(formatMoney(first.price, site.currencySymbol));

    const cartMsg = buildCartOrderMessage(
      site,
      [
        { product: first, size: 'M', quantity: 2 },
        { product: second, size: 'XL', quantity: 1 },
      ],
      { name: 'Kasun Perera', address: '12 Galle Rd, Colombo 03', note: 'Call first' }
    );
    const expectedTotal = first.price * 2 + second.price;
    expect(cartMsg).toContain(formatMoney(expectedTotal, site.currencySymbol));
    expect(cartMsg).toContain('Kasun Perera');
    expect(cartMsg).toContain('12 Galle Rd, Colombo 03');
    expect(cartMsg).toContain('Call first');
  });

  it('sanitizes control characters and enforces max length', () => {
    expect(sanitizeText('  hi\u0007\u0000there  ', 10)).toBe('hithere');
    expect(sanitizeText('abcdefghij', 5)).toBe('abcde');
  });
});

describe('Photo Magic-Byte Detection', () => {
  it('accepts valid JPEG, PNG, and WebP signatures', () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50]);

    expect(detectImageFormat(jpeg)).toBe('jpeg');
    expect(detectImageFormat(png)).toBe('png');
    expect(detectImageFormat(webp)).toBe('webp');
  });

  it('rejects disguised SVG/HTML/JS payloads', () => {
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    const html = new TextEncoder().encode('<!doctype html><html><body>xss</body></html>');
    expect(detectImageFormat(svg)).toBeNull();
    expect(detectImageFormat(html)).toBeNull();
  });
});

describe('Admin Auth (scrypt + HMAC Sessions + Fail-Closed Config)', () => {
  it('fails closed when env credentials are missing or weak', () => {
    const empty = loadAuthConfig({});
    expect(empty.isConfigured).toBe(false);

    const shortSecret = loadAuthConfig({
      ADMIN_USERNAME: 'admin',
      ADMIN_PASSWORD_HASH: hashPassword('SuperSecretPass123!'),
      ADMIN_SESSION_SECRET: 'too-short',
    });
    expect(shortSecret.isConfigured).toBe(false);
  });

  it('hashes and verifies passwords with scrypt', () => {
    const hash = hashPassword('MyStrongSportPass!99');
    expect(hash.startsWith('scrypt$')).toBe(true);
    expect(verifyPassword('MyStrongSportPass!99', hash)).toBe(true);
    expect(verifyPassword('wrong-password', hash)).toBe(false);
    expect(verifyPassword('', hash)).toBe(false);
  });

  it('creates, verifies, rejects tampered, and revokes signed session tokens', () => {
    const secret = 'a-very-strong-random-session-secret-key-at-least-32-chars';
    const { token, session } = createSessionToken('admin', secret);

    const verified = verifySessionToken(token, secret);
    expect(verified?.usr).toBe('admin');
    expect(verified?.sid).toBe(session.sid);
    expect(verifyCsrfToken(session, session.csrf)).toBe(true);
    expect(verifyCsrfToken(session, 'wrong-csrf')).toBe(false);

    // Tampered token rejected
    expect(verifySessionToken(`${token}x`, secret)).toBeNull();
    expect(verifySessionToken(token, 'different-secret-that-is-also-over-32-characters-long')).toBeNull();

    // Revoked session rejected
    revokeSession(session);
    expect(verifySessionToken(token, secret)).toBeNull();
  });

  it('verifies full admin credentials including optional TOTP', () => {
    const pass = 'CoachAdminPass!2026';
    const totpSecret = generateBase32Secret(20);
    const config = loadAuthConfig({
      ADMIN_USERNAME: 'coach',
      ADMIN_PASSWORD_HASH: hashPassword(pass),
      ADMIN_SESSION_SECRET: '123456789012345678901234567890123456',
      ADMIN_TOTP_SECRET: totpSecret,
    });
    expect(config.isConfigured).toBe(true);
    expect(config.totpEnabled).toBe(true);

    // Missing TOTP fails
    expect(verifyAdminCredentials(config, { username: 'coach', password: pass })).toBe(false);
    // Valid TOTP succeeds
    const code = generateTotpCode(totpSecret);
    expect(verifyAdminCredentials(config, { username: 'coach', password: pass, totp: code })).toBe(true);
    // Replaying same TOTP fails
    expect(verifyAdminCredentials(config, { username: 'coach', password: pass, totp: code })).toBe(false);
  });
});

describe('TOTP (RFC 6238) & Rate Limiter', () => {
  it('generates valid otpauth URI and prevents code replay', () => {
    const secret = generateBase32Secret(20);
    const uri = buildOtpAuthUri({ issuer: 'Feel the Game', account: 'admin', secret });
    expect(uri.startsWith('otpauth://totp/')).toBe(true);
    expect(uri).toContain(`secret=${secret}`);

    const now = 1_700_000_000_000;
    const code = generateTotpCode(secret, now);
    expect(code).toMatch(/^\d{6}$/);

    const used = new Set<string>();
    expect(verifyTotpCode(secret, code, { timestampMs: now, usedCodes: used })).toBe(true);
    expect(verifyTotpCode(secret, code, { timestampMs: now, usedCodes: used })).toBe(false);
    expect(verifyTotpCode(secret, '000000', { timestampMs: now, usedCodes: used })).toBe(code === '000000');
  });

  it('blocks login after 5 failed attempts and clears on success', () => {
    const key = 'test-ip-rate-limit';
    const t0 = 1_700_000_000_000;
    clearLoginFailures(key);

    for (let i = 0; i < 5; i += 1) {
      expect(checkLoginRateLimit(key, t0 + i * 1000).allowed).toBe(true);
      recordFailedLogin(key, t0 + i * 1000);
    }

    const blocked = checkLoginRateLimit(key, t0 + 6000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);

    clearLoginFailures(key);
    expect(checkLoginRateLimit(key, t0 + 7000).allowed).toBe(true);
  });
});
