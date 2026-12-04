import fs from 'fs';
import path from 'path';

export const ROOT_DIR = process.cwd();
export const WORKSPACE_DATA_DIR = path.resolve(ROOT_DIR, 'workspace-data');
export const PROJECTS_DIR = path.resolve(WORKSPACE_DATA_DIR, 'projects');
export const RENDERS_DIR = path.resolve(WORKSPACE_DATA_DIR, 'renders');
export const TEMP_DIR = path.resolve(WORKSPACE_DATA_DIR, 'temp');

export function ensureWorkspaceDirs(): void {
  fs.mkdirSync(PROJECTS_DIR, {recursive: true});
  fs.mkdirSync(RENDERS_DIR, {recursive: true});
  fs.mkdirSync(TEMP_DIR, {recursive: true});
}

export function assertSafeId(rawId: string, label = 'id'): string {
  const cleaned = String(rawId || '').trim();
  if (!/^[a-zA-Z0-9_-]{2,80}$/.test(cleaned)) {
    throw new Error(`Invalid ${label}: must be 2-80 alphanumeric, underscore, or hyphen characters.`);
  }
  return cleaned;
}

export function assertSafeFileName(rawName: string): string {
  const base = path.basename(String(rawName || '').trim());
  if (!base || base === '.' || base === '..' || base.includes('\0')) {
    throw new Error('Invalid file name.');
  }
  return base;
}

export function safeResolveInside(baseDir: string, ...segments: string[]): string {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, ...segments);
  if (resolvedTarget !== resolvedBase && !resolvedTarget.startsWith(resolvedBase + path.sep)) {
    throw new Error('Access denied: path escapes confined directory.');
  }
  return resolvedTarget;
}

function findFileRecursive(dir: string, targetNames: string[], maxDepth = 4): string | undefined {
  if (!fs.existsSync(dir) || maxDepth < 0) return undefined;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, {withFileTypes: true});
  } catch {
    return undefined;
  }

  for (const entry of entries) {
    if (entry.isFile() && targetNames.includes(entry.name)) {
      return path.join(dir, entry.name);
    }
  }
  for (const entry of entries) {
    if (entry.isDirectory()) {
      const found = findFileRecursive(path.join(dir, entry.name), targetNames, maxDepth - 1);
      if (found) return found;
    }
  }
  return undefined;
}

export function findChromeExecutable(): string | undefined {
  const envExec = process.env.REMOTION_BROWSER_EXECUTABLE;
  if (envExec && fs.existsSync(envExec)) {
    return envExec;
  }

  // 1. Scan Playwright browsers directory dynamically (already verified against container OS libs)
  const playwrightRoot = process.env.PLAYWRIGHT_BROWSERS_PATH || '/ms-playwright';
  if (fs.existsSync(playwrightRoot)) {
    const pwHeadless = findFileRecursive(playwrightRoot, ['chrome-headless-shell'], 4);
    if (pwHeadless) return pwHeadless;
    const pwChrome = findFileRecursive(playwrightRoot, ['chrome'], 4);
    if (pwChrome) return pwChrome;
  }

  // 2. Scan Remotion's cached browser inside node_modules/.remotion
  const remotionCacheDir = path.join(ROOT_DIR, 'node_modules', '.remotion');
  const remotionCached = findFileRecursive(
    remotionCacheDir,
    ['chrome-headless-shell', 'chrome'],
    5
  );
  if (remotionCached) return remotionCached;

  // 3. Standard Linux system browser binaries
  const systemCandidates = [
    '/usr/bin/chrome-headless-shell',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ];

  for (const candidate of systemCandidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  return undefined;
}
