import fs from 'node:fs';
import path from 'node:path';
import { ProductsCatalogSchema, SiteConfigSchema } from '../src/schemas/catalog';
import {
  detectImageFormat,
  findMissingImages,
  findOrphanImages,
  pruneEmptyProductDirs,
  resolveSafeImageSrc,
} from './photo-utils';

const rootDir = path.resolve(import.meta.dir, '..');
const sitePath = path.join(rootDir, 'src', 'data', 'site.json');
const productsPath = path.join(rootDir, 'src', 'data', 'products.json');
const publicDir = path.join(rootDir, 'public');
const cleanOrphans = process.argv.includes('--clean-orphans');

function fail(message: string): never {
  console.error(`\n[catalog:validate] ERROR: ${message}\n`);
  process.exit(1);
}

if (!fs.existsSync(sitePath)) fail(`Missing ${sitePath}`);
if (!fs.existsSync(productsPath)) fail(`Missing ${productsPath}`);

let siteRaw: unknown;
let productsRaw: unknown;
try {
  siteRaw = JSON.parse(fs.readFileSync(sitePath, 'utf8'));
  productsRaw = JSON.parse(fs.readFileSync(productsPath, 'utf8'));
} catch (err) {
  fail(`Invalid JSON syntax: ${err instanceof Error ? err.message : String(err)}`);
}

const siteParsed = SiteConfigSchema.safeParse(siteRaw);
if (!siteParsed.success) {
  fail(`site.json schema errors:\n${JSON.stringify(siteParsed.error.flatten(), null, 2)}`);
}

const productsParsed = ProductsCatalogSchema.safeParse(productsRaw);
if (!productsParsed.success) {
  fail(
    `products.json schema errors:\n${JSON.stringify(productsParsed.error.format(), null, 2)}`
  );
}

const catalog = productsParsed.data;
const missing = findMissingImages(publicDir, catalog.products);
if (missing.length > 0) {
  fail(`Missing product image files:\n  - ${missing.join('\n  - ')}`);
}

// Verify every referenced image is genuinely a WebP file (magic-byte check)
for (const product of catalog.products) {
  for (const img of product.images) {
    const filePath = resolveSafeImageSrc(publicDir, img.src);
    const bytes = new Uint8Array(fs.readFileSync(filePath));
    const fmt = detectImageFormat(bytes);
    if (fmt !== 'webp') {
      fail(`Image ${img.src} failed WebP magic-byte check (detected: ${fmt ?? 'unknown'})`);
    }
  }
}

const orphans = findOrphanImages(publicDir, catalog.products);
if (orphans.length > 0) {
  if (cleanOrphans) {
    for (const src of orphans) {
      const filePath = resolveSafeImageSrc(publicDir, src);
      fs.unlinkSync(filePath);
      console.log(`[catalog:validate] Removed orphan image: ${src}`);
    }
    pruneEmptyProductDirs(publicDir);
  } else {
    console.warn(
      `[catalog:validate] WARNING: ${orphans.length} orphan image(s) found:\n  - ${orphans.join('\n  - ')}\nRun "bun run catalog:clean-orphans" to delete them.`
    );
  }
}

console.log(
  `[catalog:validate] OK — ${catalog.products.length} products valid, WhatsApp +${siteParsed.data.whatsappNumber}, all WebP images verified.`
);
