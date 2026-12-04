import {execFileSync, spawnSync} from 'child_process';
import fs from 'fs';
import path from 'path';
import {ensureBrowser, openBrowser} from '@remotion/renderer';
import {ROOT_DIR, findChromeExecutable} from './paths';

export interface ContainerDiagnostics {
  platform: string;
  arch: string;
  uid: number;
  isIsolatedContainer: boolean;
  sandboxMode: 'container-no-sandbox' | 'chrome-sandbox';
  inotifyWatchesReadable: boolean;
  packageManager: 'apt-get' | 'apk' | 'dnf' | 'yum' | 'none';
  ldLibraryPath: string;
}

export interface BrowserRuntimeInfo {
  executablePath: string;
  chromeMode: 'headless-shell' | 'chrome-for-testing';
  verified: boolean;
  missingLibs: string[];
  provisionedLibsDir?: string;
  container?: ContainerDiagnostics;
}

// Critical libraries needed by Remotion's chrome-headless-shell and Playwright's Chromium
const CORE_APT_PACKAGES = [
  'libnspr4',
  'libnss3',
  'libexpat1',
  'libsqlite3-0',
  'libglib2.0-0',
  'libglib2.0-0t64',
];

const EXTRA_APT_PACKAGES = [
  'libatk1.0-0',
  'libatk1.0-0t64',
  'libatk-bridge2.0-0',
  'libatk-bridge2.0-0t64',
  'libcups2',
  'libcups2t64',
  'libdrm2',
  'libdbus-1-3',
  'libxkbcommon0',
  'libxcomposite1',
  'libxdamage1',
  'libxfixes3',
  'libxrandr2',
  'libgbm1',
  'libpango-1.0-0',
  'libcairo2',
  'libasound2',
  'libasound2t64',
  'libatspi2.0-0',
  'libatspi2.0-0t64',
  'libx11-6',
  'libxcb1',
  'libxext6',
  'libxi6',
  'libxrender1',
  'libwayland-server0',
  'libxau6',
  'libxdmcp6',
  'libxcb-dri3-0',
  'libxshmfence1',
  'libpcre2-8-0',
  'libffi8',
  'zlib1g',
  'libgl1',
  'libglvnd0',
  'libegl1',
  'fonts-liberation',
  'ca-certificates',
];

const LOCAL_LIBS_DIR = '/tmp/motionforge-chrome-libs';
const VENDOR_LIBS_DIR = path.join(ROOT_DIR, 'server', 'vendor-libs', 'linux-x64');

function getSystemLibDirs(): string[] {
  return [
    '/usr/lib/x86_64-linux-gnu',
    '/lib/x86_64-linux-gnu',
    '/usr/lib/x86_64-linux-gnu/nss',
    '/usr/lib/aarch64-linux-gnu',
    '/lib/aarch64-linux-gnu',
    '/usr/local/lib',
    '/usr/lib64',
    '/lib64',
  ];
}

function getLocalLibDirs(): string[] {
  return [
    path.join(LOCAL_LIBS_DIR, 'usr/lib/x86_64-linux-gnu'),
    path.join(LOCAL_LIBS_DIR, 'usr/lib/x86_64-linux-gnu/nss'),
    path.join(LOCAL_LIBS_DIR, 'lib/x86_64-linux-gnu'),
    path.join(LOCAL_LIBS_DIR, 'usr/lib/aarch64-linux-gnu'),
    path.join(LOCAL_LIBS_DIR, 'lib/aarch64-linux-gnu'),
    path.join(LOCAL_LIBS_DIR, 'usr/lib'),
    path.join(LOCAL_LIBS_DIR, 'lib'),
  ];
}

function getVendorLibDirs(): string[] {
  if (process.arch !== 'x64') return [];
  return [VENDOR_LIBS_DIR, path.join(VENDOR_LIBS_DIR, 'nss')];
}

let cachedRuntime: BrowserRuntimeInfo | null = null;
let inflightSetup: Promise<BrowserRuntimeInfo> | null = null;

function appendLdLibraryPath(libDirs: string[]): void {
  const existing = (process.env.LD_LIBRARY_PATH || '').split(':').filter(Boolean);
  const validNew = libDirs.filter((d) => fs.existsSync(d));
  const merged = [...new Set([...existing, ...validNew])];
  if (merged.length > 0) {
    process.env.LD_LIBRARY_PATH = merged.join(':');
  }
}

export function isIsolatedContainerRuntime(): boolean {
  if (process.env.REMOTION_CONTAINER_ISOLATED === 'true') return true;
  if (process.env.K_SERVICE || process.env.CLOUD_RUN_JOB) return true;
  if (fs.existsSync('/.dockerenv')) return true;
  try {
    const cgroup = fs.readFileSync('/proc/1/cgroup', 'utf8');
    if (/container|docker|kubepods|lxc|podman/i.test(cgroup)) {
      return true;
    }
  } catch {
    // ignore
  }
  return false;
}

export function detectPackageManager(): ContainerDiagnostics['packageManager'] {
  if (fs.existsSync('/usr/bin/apt-get') || fs.existsSync('/bin/apt-get')) return 'apt-get';
  if (fs.existsSync('/sbin/apk') || fs.existsSync('/usr/bin/apk')) return 'apk';
  if (fs.existsSync('/usr/bin/dnf')) return 'dnf';
  if (fs.existsSync('/usr/bin/yum')) return 'yum';
  return 'none';
}

export function detectContainerDiagnostics(): ContainerDiagnostics {
  const uid = typeof process.getuid === 'function' ? process.getuid() : -1;
  const isolated = isIsolatedContainerRuntime();
  // Only allow --no-sandbox when running inside an isolated container/trusted sandbox and not explicitly disabled
  const allowNoSandbox = isolated && process.env.ALLOW_CHROMIUM_NO_SANDBOX !== 'false';
  return {
    platform: process.platform,
    arch: process.arch,
    uid,
    isIsolatedContainer: isolated,
    sandboxMode: allowNoSandbox ? 'container-no-sandbox' : 'chrome-sandbox',
    inotifyWatchesReadable: fs.existsSync('/proc/sys/fs/inotify/max_user_watches'),
    packageManager: detectPackageManager(),
    ldLibraryPath: process.env.LD_LIBRARY_PATH || '',
  };
}

export function getContainerChromiumOptions() {
  const diag = detectContainerDiagnostics();
  const useNoSandbox = diag.sandboxMode === 'container-no-sandbox';

  const flags: Record<string, string | boolean> = {
    'disable-dev-shm-usage': true,
    'disable-gpu': true,
    'disable-gpu-sandbox': true,
    'use-angle': 'swiftshader',
    'enable-unsafe-swiftshader': true,
  };

  if (useNoSandbox) {
    flags['no-sandbox'] = true;
    flags['disable-setuid-sandbox'] = true;
  }

  return {
    gl: 'swiftshader' as const,
    enableMultiProcessOnLinux: false,
    ignoreCertificateErrors: true,
    flags,
  };
}

export function getMissingSharedLibs(executablePath: string): string[] {
  if (process.platform !== 'linux') return [];
  try {
    const res = spawnSync('ldd', [executablePath], {
      encoding: 'utf8',
      env: process.env,
      timeout: 8000,
    });
    const output = `${res.stdout || ''}\n${res.stderr || ''}`;
    const missing: string[] = [];
    for (const line of output.split('\n')) {
      if (line.includes('not found')) {
        const lib = line.trim().split(/\s+/)[0];
        if (lib) missing.push(lib);
      }
    }
    return [...new Set(missing)];
  } catch {
    return [];
  }
}

async function testBrowserLaunchWithRemotion(
  executablePath: string,
  chromeMode: 'headless-shell' | 'chrome-for-testing'
): Promise<{ok: boolean; errorText: string}> {
  let browser: Awaited<ReturnType<typeof openBrowser>> | null = null;
  try {
    const chromiumOptions = getContainerChromiumOptions();
    browser = await Promise.race([
      openBrowser('chrome', {
        browserExecutable: executablePath,
        chromeMode,
        chromiumOptions,
      }),
      new Promise<never>((_resolve, reject) =>
        setTimeout(() => reject(new Error('Chromium launch timed out after 15s')), 15000)
      ),
    ]);
    return {ok: true, errorText: ''};
  } catch (err) {
    return {
      ok: false,
      errorText: err instanceof Error ? err.message : String(err),
    };
  } finally {
    if (browser) {
      try {
        await browser.close({silent: true});
      } catch {
        // ignore close error
      }
    }
  }
}

function tryInstallPackagesAsRoot(log: (msg: string) => void): boolean {
  if (typeof process.getuid === 'function' && process.getuid() !== 0) {
    return false;
  }

  const pkgMgr = detectPackageManager();
  if (pkgMgr === 'apk') {
    log('جارٍ تثبيت مكتبات Chromium عبر apk...');
    const res = spawnSync(
      'apk',
      ['add', '--no-cache', 'nss', 'nspr', 'expat', 'glib', 'sqlite-libs', 'ttf-freefont'],
      {stdio: 'pipe', timeout: 120000}
    );
    return res.status === 0;
  }

  if (pkgMgr !== 'apt-get') {
    return false;
  }

  log('جارٍ تثبيت مكتبات النظام المطلوبة لتشغيل Chromium عبر apt-get...');
  try {
    execFileSync('apt-get', ['update', '-qq'], {
      stdio: 'pipe',
      env: {...process.env, DEBIAN_FRONTEND: 'noninteractive'},
      timeout: 60000,
    });
  } catch {
    // continue if apt cache already present
  }

  // Install core NSS/NSPR/Expat/SQLite/GLib packages first, then extra packages resiliently
  let anyInstalled = false;
  for (const pkg of [...CORE_APT_PACKAGES, ...EXTRA_APT_PACKAGES]) {
    const show = spawnSync('apt-cache', ['show', pkg], {stdio: 'pipe', timeout: 3000});
    if (show.status !== 0) continue;
    const installRes = spawnSync(
      'apt-get',
      ['install', '-y', '--no-install-recommends', pkg],
      {
        stdio: 'pipe',
        env: {...process.env, DEBIAN_FRONTEND: 'noninteractive'},
        timeout: 60000,
      }
    );
    if (installRes.status === 0) {
      anyInstalled = true;
    }
  }

  if (anyInstalled && fs.existsSync('/sbin/ldconfig')) {
    spawnSync('ldconfig', [], {stdio: 'pipe', timeout: 10000});
  }

  return anyInstalled;
}

function tryProvisionLocalLibsNonRoot(log: (msg: string) => void): boolean {
  if (!fs.existsSync('/usr/bin/apt-get') || !fs.existsSync('/usr/bin/dpkg-deb')) {
    return false;
  }

  log('جارٍ تنزيل واستخراج مكتبات Chromium في المسار المحلي (بدون صلاحيات root)...');
  const debDir = '/tmp/motionforge-debs';
  fs.mkdirSync(debDir, {recursive: true});
  fs.mkdirSync(LOCAL_LIBS_DIR, {recursive: true});

  try {
    const aptStateDir = '/tmp/motionforge-apt-state';
    const aptCacheDir = '/tmp/motionforge-apt-cache';
    fs.mkdirSync(path.join(aptStateDir, 'lists/partial'), {recursive: true});
    fs.mkdirSync(path.join(aptCacheDir, 'archives/partial'), {recursive: true});

    const aptOpts = [
      '-o', `Dir::State=${aptStateDir}`,
      '-o', 'Dir::State::status=/var/lib/dpkg/status',
      '-o', `Dir::Cache=${aptCacheDir}`,
    ];

    spawnSync('apt-get', [...aptOpts, 'update', '-qq'], {stdio: 'pipe', timeout: 60000});

    for (const pkg of [...CORE_APT_PACKAGES, ...EXTRA_APT_PACKAGES]) {
      const check = spawnSync('apt-cache', [...aptOpts, 'show', pkg], {stdio: 'pipe', timeout: 3000});
      if (check.status !== 0) continue;
      spawnSync('apt-get', [...aptOpts, 'download', pkg], {
        cwd: debDir,
        stdio: 'pipe',
        timeout: 45000,
      });
    }

    const debFiles = fs.readdirSync(debDir).filter((f) => f.endsWith('.deb'));
    for (const deb of debFiles) {
      spawnSync('dpkg-deb', ['-x', path.join(debDir, deb), LOCAL_LIBS_DIR], {
        stdio: 'pipe',
        timeout: 15000,
      });
    }

    const localDirs = getLocalLibDirs();
    appendLdLibraryPath(localDirs);
    return debFiles.length > 0;
  } catch {
    return false;
  } finally {
    try {
      fs.rmSync(debDir, {recursive: true, force: true});
    } catch {
      // ignore
    }
  }
}

export async function ensureBrowserRuntimeReady(
  logFn?: (msg: string) => void
): Promise<BrowserRuntimeInfo> {
  const log = logFn || (() => {});

  if (cachedRuntime?.verified && fs.existsSync(cachedRuntime.executablePath)) {
    return cachedRuntime;
  }

  if (inflightSetup) {
    return inflightSetup;
  }

  inflightSetup = (async (): Promise<BrowserRuntimeInfo> => {
    // 1. Verify existing system library directories and previously extracted local libs in LD_LIBRARY_PATH
    appendLdLibraryPath([...getSystemLibDirs(), ...getLocalLibDirs()]);

    // 2. Resolve or download Chrome Headless Shell compatible with Remotion
    let executablePath = findChromeExecutable();
    let chromeMode: 'headless-shell' | 'chrome-for-testing' = 'headless-shell';

    if (!executablePath) {
      log('لم يُعثر على Chrome محلي؛ جارٍ تجهيز متصفح Remotion Headless...');
      const status = await ensureBrowser({
        chromeMode: 'headless-shell',
        logLevel: 'warn',
      });
      if (status.type === 'user-defined-path' || status.type === 'local-puppeteer-browser') {
        executablePath = status.path;
      } else {
        executablePath = findChromeExecutable();
      }
    }

    if (!executablePath) {
      throw new Error(
        'تعذر العثور على ملف تشغيل Chrome Headless أو تحميله داخل بيئة الخادم.'
      );
    }

    chromeMode = executablePath.includes('headless-shell')
      ? 'headless-shell'
      : 'chrome-for-testing';

    // 3. Check shared OS libraries via ldd and auto-heal missing dependencies
    let missingLibs = getMissingSharedLibs(executablePath);
    if (missingLibs.length > 0) {
      log(`اكتشاف نقص في مكتبات النظام: ${missingLibs.join(', ')}`);
      const installedAsRoot = tryInstallPackagesAsRoot(log);
      missingLibs = getMissingSharedLibs(executablePath);

      if (missingLibs.length > 0 && !installedAsRoot) {
        tryProvisionLocalLibsNonRoot(log);
        missingLibs = getMissingSharedLibs(executablePath);
      }

      if (missingLibs.length > 0) {
        const vendorDirs = getVendorLibDirs();
        if (vendorDirs.some((d) => fs.existsSync(d))) {
          log('استخدام مكتبات Chromium المرفقة عبر LD_LIBRARY_PATH (وضع الحاوية المقيّدة)...');
          appendLdLibraryPath(vendorDirs);
          missingLibs = getMissingSharedLibs(executablePath);
        }
      }
    }

    if (missingLibs.length > 0) {
      throw new Error(
        `Failed to launch the browser process!\nالمكتبات الناقصة بعد التهيئة: ${missingLibs.join(', ')}`
      );
    }

    // 4. Verify real Remotion openBrowser() launch in current container environment
    let launchCheck = await testBrowserLaunchWithRemotion(executablePath, chromeMode);
    if (!launchCheck.ok) {
      // Fallback: ensure vendor libs are in LD_LIBRARY_PATH if NSS dynamic plugins failed to dlopen
      const vendorDirs = getVendorLibDirs();
      if (vendorDirs.some((d) => fs.existsSync(d))) {
        appendLdLibraryPath(vendorDirs);
        launchCheck = await testBrowserLaunchWithRemotion(executablePath, chromeMode);
      }
    }

    if (!launchCheck.ok) {
      throw new Error(`Failed to launch the browser process!\n${launchCheck.errorText}`);
    }

    const info: BrowserRuntimeInfo = {
      executablePath,
      chromeMode,
      verified: true,
      missingLibs: [],
      provisionedLibsDir: fs.existsSync(LOCAL_LIBS_DIR) ? LOCAL_LIBS_DIR : undefined,
      container: detectContainerDiagnostics(),
    };
    cachedRuntime = info;
    return info;
  })();

  try {
    return await inflightSetup;
  } finally {
    inflightSetup = null;
  }
}

export function getCachedBrowserRuntime(): BrowserRuntimeInfo | null {
  if (cachedRuntime) return cachedRuntime;
  const execPath = findChromeExecutable();
  if (!execPath) return null;
  const missingLibs = getMissingSharedLibs(execPath);
  return {
    executablePath: execPath,
    chromeMode: execPath.includes('headless-shell') ? 'headless-shell' : 'chrome-for-testing',
    verified: missingLibs.length === 0,
    missingLibs,
    container: detectContainerDiagnostics(),
  };
}
