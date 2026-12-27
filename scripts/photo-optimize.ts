import fs from 'node:fs';
import path from 'node:path';
import { processAndSaveImage } from './photo-utils';

const rootDir = path.resolve(import.meta.dir, '..');
const publicDir = path.join(rootDir, 'public');

const [slug, inputPath, customName] = process.argv.slice(2);

if (!slug || !inputPath) {
  console.error(
    'Usage: bun run photo:optimize <product-slug> <path-to-image> [output-base-name]'
  );
  process.exit(1);
}

const resolvedInput = path.resolve(process.cwd(), inputPath);
if (!fs.existsSync(resolvedInput)) {
  console.error(`File not found: ${resolvedInput}`);
  process.exit(1);
}

const rawBytes = new Uint8Array(fs.readFileSync(resolvedInput));
const baseName = customName || path.basename(resolvedInput, path.extname(resolvedInput));

try {
  const result = await processAndSaveImage(rawBytes, {
    publicDir,
    slug,
    baseName,
    overwrite: false,
  });
  console.log(JSON.stringify(result, null, 2));
} catch (err) {
  console.error(
    `[photo:optimize] ERROR: ${err instanceof Error ? err.message : String(err)}`
  );
  process.exit(1);
}
