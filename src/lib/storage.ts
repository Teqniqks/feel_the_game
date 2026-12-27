import fs from 'node:fs';
import path from 'node:path';
import {
  ProductsCatalogSchema,
  SiteConfigSchema,
  type ProductsCatalog,
  type SiteConfig,
} from '../schemas/catalog';

export interface StoragePaths {
  rootDir: string;
  dataDir: string;
  publicDir: string;
  backupDir: string;
  sitePath: string;
  productsPath: string;
}

function copyDirIfMissing(srcDir: string, destDir: string): void {
  if (!fs.existsSync(srcDir) || fs.existsSync(destDir)) return;
  fs.mkdirSync(destDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      copyDirIfMissing(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

export function getStoragePaths(): StoragePaths {
  const rootDir = process.cwd();
  const customBase = process.env.FTG_DATA_DIR?.trim();

  if (customBase) {
    const base = path.resolve(customBase);
    const dataDir = path.join(base, 'data');
    const publicDir = path.join(base, 'public');
    const backupDir = path.join(base, 'backups');

    // Auto-seed persistent volume on first startup
    const seedDataDir = path.join(rootDir, 'src', 'data');
    const seedImagesDir = path.join(rootDir, 'public', 'images', 'products');
    const targetImagesDir = path.join(publicDir, 'images', 'products');

    fs.mkdirSync(dataDir, { recursive: true });
    for (const file of ['site.json', 'products.json']) {
      const target = path.join(dataDir, file);
      const source = path.join(seedDataDir, file);
      if (!fs.existsSync(target) && fs.existsSync(source)) {
        fs.copyFileSync(source, target);
      }
    }
    copyDirIfMissing(seedImagesDir, targetImagesDir);

    return {
      rootDir,
      dataDir,
      publicDir,
      backupDir,
      sitePath: path.join(dataDir, 'site.json'),
      productsPath: path.join(dataDir, 'products.json'),
    };
  }

  const dataDir = path.join(rootDir, 'src', 'data');
  return {
    rootDir,
    dataDir,
    publicDir: path.join(rootDir, 'public'),
    backupDir: path.join(rootDir, '.admin-backups'),
    sitePath: path.join(dataDir, 'site.json'),
    productsPath: path.join(dataDir, 'products.json'),
  };
}

function atomicWriteJson(filePath: string, data: unknown, backupDir: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.mkdirSync(backupDir, { recursive: true });

  if (fs.existsSync(filePath)) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupName = `${path.basename(filePath, '.json')}-${stamp}.json`;
    fs.copyFileSync(filePath, path.join(backupDir, backupName));
  }

  const serialized = `${JSON.stringify(data, null, 2)}\n`;
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, serialized, 'utf8');
  fs.renameSync(tmpPath, filePath);
}

export function readSiteConfig(): SiteConfig {
  const { sitePath } = getStoragePaths();
  const raw = JSON.parse(fs.readFileSync(sitePath, 'utf8'));
  return SiteConfigSchema.parse(raw);
}

export function readProductsCatalog(): ProductsCatalog {
  const { productsPath } = getStoragePaths();
  const raw = JSON.parse(fs.readFileSync(productsPath, 'utf8'));
  return ProductsCatalogSchema.parse(raw);
}

export function writeSiteConfig(input: unknown): SiteConfig {
  const parsed = SiteConfigSchema.parse(input);
  const { sitePath, backupDir } = getStoragePaths();
  atomicWriteJson(sitePath, parsed, backupDir);
  return parsed;
}

export function writeProductsCatalog(input: unknown): ProductsCatalog {
  const parsed = ProductsCatalogSchema.parse(input);
  const updated: ProductsCatalog = {
    ...parsed,
    updatedAt: new Date().toISOString().slice(0, 10),
  };
  const { productsPath, backupDir } = getStoragePaths();
  atomicWriteJson(productsPath, updated, backupDir);
  return updated;
}
