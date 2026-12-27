import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import type { Product } from '../src/schemas/catalog';

export const MAX_IMAGE_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

export type DetectedImageFormat = 'jpeg' | 'png' | 'webp' | 'avif' | null;

/**
 * Verifies real image format strictly from binary magic bytes.
 * Rejects SVGs, HTML, scripts, and disguised payloads.
 */
export function detectImageFormat(buffer: Uint8Array): DetectedImageFormat {
  if (buffer.length < 12) return null;

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'png';
  }

  // WebP: RIFF....WEBP
  if (
    buffer[0] === 0x52 && // R
    buffer[1] === 0x49 && // I
    buffer[2] === 0x46 && // F
    buffer[3] === 0x46 && // F
    buffer[8] === 0x57 && // W
    buffer[9] === 0x45 && // E
    buffer[10] === 0x42 && // B
    buffer[11] === 0x50 // P
  ) {
    return 'webp';
  }

  // AVIF / HEIF ISO BMFF: ....ftyp(avif|avis|mif1)
  if (
    buffer[4] === 0x66 && // f
    buffer[5] === 0x74 && // t
    buffer[6] === 0x79 && // y
    buffer[7] === 0x70 // p
  ) {
    const brand = String.fromCharCode(
      buffer[8] ?? 0,
      buffer[9] ?? 0,
      buffer[10] ?? 0,
      buffer[11] ?? 0
    );
    if (brand === 'avif' || brand === 'avis' || brand === 'mif1') {
      return 'avif';
    }
  }

  return null;
}

export function sanitizeSlug(input: string): string {
  const cleaned = input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  if (cleaned.length < 2) {
    throw new Error(`Invalid product slug derived from "${input}"`);
  }
  return cleaned;
}

export function sanitizeFilename(input: string): string {
  const extStripped = input.replace(/\.[^.]+$/, '');
  const cleaned = extStripped
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^[-_.]+|[-_.]+$/g, '')
    .slice(0, 64);
  return cleaned || `photo-${Date.now()}`;
}

export function getProductsImagesRoot(publicDir: string): string {
  return path.resolve(publicDir, 'images', 'products');
}

/**
 * Resolves a product image path and asserts strict directory containment
 * inside `<publicDir>/images/products` to prevent path traversal.
 */
export function resolveSafeProductImagePath(
  publicDir: string,
  slug: string,
  filename: string
): string {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    throw new Error(`Invalid slug "${slug}"`);
  }
  if (!/^[a-z0-9][a-z0-9._-]*\.webp$/.test(filename) || filename.includes('..')) {
    throw new Error(`Invalid filename "${filename}"`);
  }
  const root = getProductsImagesRoot(publicDir);
  const resolved = path.resolve(root, slug, filename);
  if (!resolved.startsWith(root + path.sep)) {
    throw new Error('Resolved path escapes products image directory');
  }
  return resolved;
}

export function resolveSafeImageSrc(publicDir: string, src: string): string {
  const match = src.match(
    /^\/images\/products\/([a-z0-9]+(?:-[a-z0-9]+)*)\/([a-z0-9][a-z0-9._-]*\.webp)$/
  );
  if (!match) {
    throw new Error(`Unsafe image src "${src}"`);
  }
  return resolveSafeProductImagePath(publicDir, match[1], match[2]);
}

export interface ProcessImageResult {
  src: string;
  filePath: string;
  width: number;
  height: number;
  bytes: number;
}

/**
 * Validates magic bytes & size, strips EXIF/IPTC/XMP metadata, auto-orients,
 * resizes to fit web bounds, converts to WebP, and writes safely.
 */
export async function processAndSaveImage(
  buffer: Uint8Array,
  options: {
    publicDir: string;
    slug: string;
    baseName: string;
    maxWidth?: number;
    maxHeight?: number;
    quality?: number;
    overwrite?: boolean;
  }
): Promise<ProcessImageResult> {
  if (buffer.byteLength === 0) {
    throw new Error('Image buffer is empty');
  }
  if (buffer.byteLength > MAX_IMAGE_UPLOAD_BYTES) {
    throw new Error(
      `Image exceeds maximum size of ${MAX_IMAGE_UPLOAD_BYTES / (1024 * 1024)} MB`
    );
  }

  const format = detectImageFormat(buffer);
  if (!format) {
    throw new Error(
      'Unsupported or invalid image file. Only genuine JPEG, PNG, WebP, or AVIF images are allowed.'
    );
  }

  const safeSlug = sanitizeSlug(options.slug);
  const safeBase = sanitizeFilename(options.baseName);
  const root = getProductsImagesRoot(options.publicDir);
  const targetDir = path.resolve(root, safeSlug);
  if (!targetDir.startsWith(root + path.sep)) {
    throw new Error('Target directory escapes products image root');
  }
  fs.mkdirSync(targetDir, { recursive: true });

  let filename = `${safeBase}.webp`;
  if (!options.overwrite) {
    let counter = 1;
    while (fs.existsSync(path.join(targetDir, filename))) {
      counter += 1;
      filename = `${safeBase}-${counter}.webp`;
    }
  }

  const filePath = resolveSafeProductImagePath(options.publicDir, safeSlug, filename);
  const maxWidth = options.maxWidth ?? 1200;
  const maxHeight = options.maxHeight ?? 1500;
  const quality = options.quality ?? 84;

  // Note: sharp strips EXIF/IPTC/XMP metadata by default when withMetadata() is NOT called.
  const { data, info } = await sharp(buffer, { failOn: 'error', limitInputPixels: 40_000_000 })
    .rotate()
    .resize({
      width: maxWidth,
      height: maxHeight,
      fit: 'inside',
      withoutEnlargement: true,
    })
    .webp({ quality, effort: 5 })
    .toBuffer({ resolveWithObject: true });

  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, data);
  fs.renameSync(tmpPath, filePath);

  return {
    src: `/images/products/${safeSlug}/${filename}`,
    filePath,
    width: info.width,
    height: info.height,
    bytes: data.byteLength,
  };
}

export function listAllProductImages(publicDir: string): string[] {
  const root = getProductsImagesRoot(publicDir);
  if (!fs.existsSync(root)) return [];

  const results: string[] = [];
  for (const slugEntry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!slugEntry.isDirectory()) continue;
    const slug = slugEntry.name;
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) continue;
    const dir = path.join(root, slug);
    for (const fileEntry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!fileEntry.isFile()) continue;
      if (!fileEntry.name.endsWith('.webp')) continue;
      results.push(`/images/products/${slug}/${fileEntry.name}`);
    }
  }
  return results.sort();
}

export function findOrphanImages(publicDir: string, products: Product[]): string[] {
  const referenced = new Set<string>();
  for (const product of products) {
    for (const img of product.images) {
      referenced.add(img.src);
    }
  }
  return listAllProductImages(publicDir).filter((src) => !referenced.has(src));
}

export function findMissingImages(publicDir: string, products: Product[]): string[] {
  const missing: string[] = [];
  const seen = new Set<string>();
  for (const product of products) {
    for (const img of product.images) {
      if (seen.has(img.src)) continue;
      seen.add(img.src);
      try {
        const filePath = resolveSafeImageSrc(publicDir, img.src);
        if (!fs.existsSync(filePath)) missing.push(img.src);
      } catch {
        missing.push(img.src);
      }
    }
  }
  return missing;
}

export function pruneEmptyProductDirs(publicDir: string): void {
  const root = getProductsImagesRoot(publicDir);
  if (!fs.existsSync(root)) return;
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const dir = path.join(root, entry.name);
    if (fs.readdirSync(dir).length === 0) {
      fs.rmdirSync(dir);
    }
  }
}
