import * as fs from 'node:fs';
import * as path from 'node:path';

const CACHE_DIR = '.flagpilot';
const CACHE_FILE = 'cache.json';

export interface CacheData {
  projects?: unknown[];
  environments?: unknown[];
  flags?: unknown[];
  lastFetched?: Record<string, string>;
}

/** Get the cache file path */
function getCachePath(cwd: string = process.cwd()): string {
  return path.join(cwd, CACHE_DIR, CACHE_FILE);
}

/** Load cache from disk */
export function loadCache(cwd: string = process.cwd()): CacheData {
  const cachePath = getCachePath(cwd);
  if (!fs.existsSync(cachePath)) {
    return {};
  }
  try {
    return JSON.parse(fs.readFileSync(cachePath, 'utf-8'));
  } catch {
    return {};
  }
}

/** Save cache to disk */
export function saveCache(data: CacheData, cwd: string = process.cwd()): void {
  const cacheDir = path.join(cwd, CACHE_DIR);
  if (!fs.existsSync(cacheDir)) {
    fs.mkdirSync(cacheDir, { recursive: true });
  }
  fs.writeFileSync(getCachePath(cwd), JSON.stringify(data, null, 2), 'utf-8');
}

/** Clear cache */
export function clearCache(cwd: string = process.cwd()): void {
  const cachePath = getCachePath(cwd);
  if (fs.existsSync(cachePath)) {
    fs.unlinkSync(cachePath);
  }
}

/** Save a report to the reports directory */
export function saveReport(
  filename: string,
  data: unknown,
  cwd: string = process.cwd()
): string {
  const reportsDir = path.join(cwd, '.flagpilot-reports');
  if (!fs.existsSync(reportsDir)) {
    fs.mkdirSync(reportsDir, { recursive: true });
  }
  const filePath = path.join(reportsDir, filename);
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
  return filePath;
}
