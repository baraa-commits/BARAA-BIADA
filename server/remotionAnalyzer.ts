import * as esbuild from 'esbuild';
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import type {CompositionConfig, StructuredRenderError} from '../src/types/studio';
import {ROOT_DIR, safeResolveInside} from './paths';

export interface AnalysisResult {
  ok: boolean;
  config?: CompositionConfig;
  warnings: string[];
  error?: StructuredRenderError;
}

const BUILTIN_ALLOWED_PREFIXES = [
  'react',
  'react-dom',
  'remotion',
  '@remotion/',
  'lucide-react',
];

function findLineForSubstring(code: string, needle: string): number | undefined {
  const lines = code.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].includes(needle)) {
      return i + 1;
    }
  }
  return undefined;
}

function checkPackageExists(pkgName: string): boolean {
  if (pkgName.startsWith('./') || pkgName.startsWith('../')) {
    return true;
  }
  if (BUILTIN_ALLOWED_PREFIXES.some((prefix) => pkgName === prefix || pkgName.startsWith(prefix))) {
    // Check specific package root in node_modules just in case
    const parts = pkgName.startsWith('@') ? pkgName.split('/').slice(0, 2).join('/') : pkgName.split('/')[0];
    return fs.existsSync(path.join(ROOT_DIR, 'node_modules', parts));
  }
  const parts = pkgName.startsWith('@') ? pkgName.split('/').slice(0, 2).join('/') : pkgName.split('/')[0];
  return fs.existsSync(path.join(ROOT_DIR, 'node_modules', parts));
}

function extractImports(code: string): Array<{pkg: string; line: number}> {
  const results: Array<{pkg: string; line: number}> = [];
  const lines = code.split(/\r?\n/);
  const importRegex = /^\s*import\s+(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/;
  const dynamicImportRegex = /import\(\s*['"]([^'"]+)['"]\s*\)/g;
  const requireRegex = /require\(\s*['"]([^'"]+)['"]\s*\)/g;

  for (let i = 0; i < lines.length; i++) {
    const lineText = lines[i];
    const m1 = lineText.match(importRegex);
    if (m1?.[1]) {
      results.push({pkg: m1[1], line: i + 1});
    }
    let m2: RegExpExecArray | null;
    while ((m2 = dynamicImportRegex.exec(lineText)) !== null) {
      results.push({pkg: m2[1], line: i + 1});
    }
    let m3: RegExpExecArray | null;
    while ((m3 = requireRegex.exec(lineText)) !== null) {
      results.push({pkg: m3[1], line: i + 1});
    }
  }

  return results;
}

function extractStaticFileRefs(code: string): Array<{assetPath: string; line: number}> {
  const refs: Array<{assetPath: string; line: number}> = [];
  const lines = code.split(/\r?\n/);
  const regex = /staticFile\(\s*['"]([^'"]+)['"]\s*\)/g;

  for (let i = 0; i < lines.length; i++) {
    let m: RegExpExecArray | null;
    while ((m = regex.exec(lines[i])) !== null) {
      refs.push({assetPath: m[1], line: i + 1});
    }
  }
  return refs;
}

function parseCompositionConfigObject(code: string): Partial<CompositionConfig> | null {
  // Match: export const compositionConfig = { ... }; or const compositionConfig = { ... };
  const match = code.match(/(?:export\s+)?const\s+compositionConfig\s*(?::\s*[^=]+)?=\s*(\{[\s\S]*?\})\s*;?/);
  if (!match?.[1]) {
    return null;
  }

  try {
    const evaluated = vm.runInNewContext(`(${match[1]})`, Object.create(null), {
      timeout: 150,
    });
    if (evaluated && typeof evaluated === 'object') {
      return evaluated as Partial<CompositionConfig>;
    }
  } catch {
    // Fallback regex parsing for simple fields
    const objStr = match[1];
    const parsed: Partial<CompositionConfig> = {};
    const idM = objStr.match(/id\s*:\s*['"]([^'"]+)['"]/);
    if (idM) parsed.id = idM[1];
    const widthM = objStr.match(/width\s*:\s*([0-9.]+)/);
    if (widthM) parsed.width = Number(widthM[1]);
    const heightM = objStr.match(/height\s*:\s*([0-9.]+)/);
    if (heightM) parsed.height = Number(heightM[1]);
    const fpsM = objStr.match(/fps\s*:\s*([0-9.]+)/);
    if (fpsM) parsed.fps = Number(fpsM[1]);
    const durSecM = objStr.match(/durationInSeconds\s*:\s*([0-9.]+)/);
    if (durSecM) parsed.durationInSeconds = Number(durSecM[1]);
    const durFramesM = objStr.match(/durationInFrames\s*:\s*([0-9.]+)/);
    if (durFramesM) parsed.durationInFrames = Number(durFramesM[1]);
    return parsed;
  }

  return null;
}

function parseCompositionTag(code: string): Partial<CompositionConfig> | null {
  const tagMatch = code.match(/<Composition\b([\s\S]*?)(?:\/>|>)/);
  if (!tagMatch?.[1]) {
    return null;
  }
  const attrs = tagMatch[1];
  const parsed: Partial<CompositionConfig> = {};

  const idM = attrs.match(/id\s*=\s*(?:\{\s*)?['"]([^'"]+)['"]/);
  if (idM) parsed.id = idM[1];

  const widthM = attrs.match(/width\s*=\s*\{?\s*([0-9.]+)\s*\}?/);
  if (widthM) parsed.width = Number(widthM[1]);

  const heightM = attrs.match(/height\s*=\s*\{?\s*([0-9.]+)\s*\}?/);
  if (heightM) parsed.height = Number(heightM[1]);

  const fpsM = attrs.match(/fps\s*=\s*\{?\s*([0-9.]+)\s*\}?/);
  if (fpsM) parsed.fps = Number(fpsM[1]);

  const durFramesM = attrs.match(/durationInFrames\s*=\s*\{?\s*([0-9.]+)\s*\}?/);
  if (durFramesM) parsed.durationInFrames = Number(durFramesM[1]);

  const compM = attrs.match(/component\s*=\s*\{\s*([A-Za-z0-9_]+)\s*\}/);
  if (compM) parsed.componentName = compM[1];

  return parsed;
}

function detectExports(code: string): {
  hasDefaultExport: boolean;
  hasRegisterRoot: boolean;
  namedComponent?: string;
} {
  const hasDefaultExport = /export\s+default\s+/.test(code);
  const hasRegisterRoot = /registerRoot\s*\(/.test(code);

  let namedComponent: string | undefined;
  const namedMatch = code.match(
    /export\s+(?:const|function)\s+([A-Z][A-Za-z0-9_]*)\b/
  );
  if (namedMatch?.[1]) {
    namedComponent = namedMatch[1];
  }

  return {hasDefaultExport, hasRegisterRoot, namedComponent};
}

export async function analyzeRemotionTsx(
  code: string,
  publicDir?: string
): Promise<AnalysisResult> {
  const warnings: string[] = [];

  if (!code || !code.trim()) {
    return {
      ok: false,
      warnings,
      error: {
        code: 'INVALID_TSX',
        titleAr: 'الكود فارغ',
        messageAr: 'لم يتم إدخال أي كود TSX في المحرر.',
        suggestionAr: 'اكتب أو الصق كود React + Remotion TSX، أو اختر قالباً جاهزاً للبدء.',
        line: 1,
      },
    };
  }

  // 1. Validate TSX syntax with esbuild
  try {
    await esbuild.transform(code, {
      loader: 'tsx',
      jsx: 'automatic',
      format: 'esm',
      sourcefile: 'composition.tsx',
    });
  } catch (err: unknown) {
    const esErr = err as {errors?: Array<{text: string; location?: {line: number; column: number}}>; message?: string};
    const first = esErr.errors?.[0];
    return {
      ok: false,
      warnings,
      error: {
        code: 'INVALID_TSX',
        titleAr: 'ملف TSX غير صالح — خطأ في الصياغة',
        messageAr: first
          ? `خطأ في السطر ${first.location?.line ?? '?'}: ${first.text}`
          : 'فشل تحليل كود TypeScript / JSX.',
        suggestionAr: 'راجع الأقواس، العلامات المغلقة في JSX، وصيغة TypeScript عند السطر المحدد.',
        line: first?.location?.line,
        column: first?.location?.column,
        rawError: esErr.message || String(err),
      },
    };
  }

  // 2. Check imported modules
  const imports = extractImports(code);
  for (const imp of imports) {
    if (!checkPackageExists(imp.pkg)) {
      return {
        ok: false,
        warnings,
        error: {
          code: 'MODULE_NOT_FOUND',
          titleAr: 'لم يتم العثور على الوحدة (Module Not Found)',
          messageAr: `الحزمة "${imp.pkg}" المستوردة في السطر ${imp.line} غير مثبتة في بيئة الرندر.`,
          suggestionAr:
            'استخدم الحزم المدعومة (react, remotion, @remotion/shapes, @remotion/transitions, lucide-react) أو أزل الاستيراد غير المدعوم.',
          line: imp.line,
          missingItem: imp.pkg,
          rawError: `Cannot find module '${imp.pkg}'`,
        },
      };
    }
  }

  // 3. Check staticFile(...) asset references against project publicDir
  const assetRefs = extractStaticFileRefs(code);
  if (publicDir) {
    for (const ref of assetRefs) {
      const cleanRel = ref.assetPath.replace(/^\/+/, '');
      let exists = false;
      try {
        const target = safeResolveInside(publicDir, cleanRel);
        exists = fs.existsSync(target) && fs.statSync(target).isFile();
      } catch {
        exists = false;
      }

      if (!exists) {
        return {
          ok: false,
          warnings,
          error: {
            code: 'MISSING_ASSET',
            titleAr: 'ملف أصل مفقود (صورة / صوت / فيديو)',
            messageAr: `الملف "${ref.assetPath}" المشار إليه عبر staticFile() في السطر ${ref.line} غير موجود في أصول المشروع.`,
            suggestionAr: `ارفع ملف "${path.basename(cleanRel)}" في قسم "أصول المشروع" بالشريط الجانبي أو عدّل الاسم في السطر ${ref.line}.`,
            line: ref.line,
            missingItem: ref.assetPath,
            rawError: `ENOENT: Static asset not found: public/${cleanRel}`,
          },
        };
      }
    }
  }

  // 4. Detect Exports & Composition
  const exportsInfo = detectExports(code);
  const rawConfig = parseCompositionConfigObject(code);
  const tagConfig = parseCompositionTag(code);

  if (!exportsInfo.hasDefaultExport && !exportsInfo.hasRegisterRoot && !exportsInfo.namedComponent && !tagConfig) {
    return {
      ok: false,
      warnings,
      error: {
        code: 'MISSING_COMPOSITION',
        titleAr: 'التركيب الرئيسي مفقود (Missing Composition)',
        messageAr: 'لم يتم العثور على مكون React مُصدّر (export default) أو تعريف <Composition>.',
        suggestionAr:
          'أضف "export default MyComponent;" في نهاية الملف، أو صدّر مكوناً باسم يبدأ بحرف كبير، أو استخدم <Composition>.',
        line: code.split(/\r?\n/).length,
      },
    };
  }

  if (!rawConfig && !tagConfig) {
    warnings.push('لم يتم العثور على compositionConfig؛ سيتم استخدام إعدادات اللوحة الجانبية الافتراضية.');
  }

  const mergedSource = rawConfig || tagConfig || {};
  const sourceType: CompositionConfig['source'] = rawConfig
    ? 'compositionConfig'
    : tagConfig
      ? 'CompositionTag'
      : 'inferred';

  const fps = typeof mergedSource.fps === 'number' ? mergedSource.fps : 30;
  const width = typeof mergedSource.width === 'number' ? mergedSource.width : 1920;
  const height = typeof mergedSource.height === 'number' ? mergedSource.height : 1080;

  let durationInFrames: number;
  let durationInSeconds: number;

  if (typeof mergedSource.durationInFrames === 'number') {
    durationInFrames = Math.round(mergedSource.durationInFrames);
    durationInSeconds = Number((durationInFrames / fps).toFixed(2));
  } else if (typeof mergedSource.durationInSeconds === 'number') {
    durationInSeconds = mergedSource.durationInSeconds;
    durationInFrames = Math.round(durationInSeconds * fps);
  } else {
    durationInSeconds = 5;
    durationInFrames = Math.round(5 * fps);
  }

  if (!Number.isFinite(fps) || fps <= 0 || fps > 240) {
    return {
      ok: false,
      warnings,
      error: {
        code: 'INVALID_DURATION',
        titleAr: 'معدل إطارات (FPS) غير صالح',
        messageAr: `قيمة fps (${fps}) غير صالحة. يجب أن تكون بين 1 و 240.`,
        suggestionAr: 'اضبط fps في compositionConfig إلى 24 أو 30 أو 60.',
        line: findLineForSubstring(code, 'fps'),
      },
    };
  }

  if (!Number.isFinite(durationInFrames) || durationInFrames <= 0 || durationInFrames > 18000) {
    return {
      ok: false,
      warnings,
      error: {
        code: 'INVALID_DURATION',
        titleAr: 'مدة الفيديو غير صالحة',
        messageAr: `المدة المحسوبة (${durationInFrames} إطار) غير صالحة. يجب أن تكون أكبر من 0 وأقل من 18000 إطار.`,
        suggestionAr: 'تأكد من أن durationInSeconds أو durationInFrames رقم موجب.',
        line:
          findLineForSubstring(code, 'durationInSeconds') ||
          findLineForSubstring(code, 'durationInFrames'),
      },
    };
  }

  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 16 || height < 16 || width > 7680 || height > 4320) {
    return {
      ok: false,
      warnings,
      error: {
        code: 'INVALID_DURATION',
        titleAr: 'أبعاد الفيديو غير صالحة',
        messageAr: `الأبعاد (${width}×${height}) خارج النطاق المدعوم.`,
        suggestionAr: 'اضبط width و height إلى قيم صحيحة مثل 1920×1080 أو 1080×1920.',
        line: findLineForSubstring(code, 'width') || findLineForSubstring(code, 'height'),
      },
    };
  }

  const rawId = mergedSource.id || exportsInfo.namedComponent || 'MainComposition';
  const safeId = rawId.replace(/[^a-zA-Z0-9-]/g, '') || 'MainComposition';

  return {
    ok: true,
    warnings,
    config: {
      id: safeId,
      width: Math.round(width),
      height: Math.round(height),
      fps: Math.round(fps),
      durationInFrames,
      durationInSeconds,
      source: sourceType,
      hasRegisterRoot: exportsInfo.hasRegisterRoot,
      exportType: exportsInfo.hasRegisterRoot
        ? 'registerRoot'
        : exportsInfo.hasDefaultExport
          ? 'default'
          : 'named',
      componentName: tagConfig?.componentName || exportsInfo.namedComponent,
    },
  };
}

export function classifyRuntimeOrBundleError(err: unknown, code: string): StructuredRenderError {
  const message = err instanceof Error ? err.message : String(err);

  // Extract line number if present in webpack/esbuild/babel message
  const lineMatch =
    message.match(/composition\.tsx:(\d+):(\d+)/) ||
    message.match(/Composition\.tsx:(\d+):(\d+)/) ||
    message.match(/\((\d+):(\d+)\)/);

  const line = lineMatch ? Number(lineMatch[1]) : undefined;
  const column = lineMatch ? Number(lineMatch[2]) : undefined;

  if (/Module not found|Cannot find module|Can't resolve/i.test(message)) {
    const modMatch = message.match(/(?:Can't resolve|Cannot find module)\s+['"]([^'"]+)['"]/i);
    return {
      code: 'MODULE_NOT_FOUND',
      titleAr: 'لم يتم العثور على الوحدة (Module Not Found)',
      messageAr: modMatch
        ? `تعذر العثور على الحزمة أو الملف "${modMatch[1]}".`
        : 'تعذر العثور على إحدى الوحدات المستوردة داخل الكود.',
      suggestionAr: 'تحقق من أسماء الحزم المستوردة أو مسارات الملفات المحلية في الكود.',
      line: line || (modMatch ? findLineForSubstring(code, modMatch[1]) : undefined),
      column,
      missingItem: modMatch?.[1],
      rawError: message,
    };
  }

  if (/ENOENT|404|staticFile|not found.*public/i.test(message)) {
    return {
      code: 'MISSING_ASSET',
      titleAr: 'ملف أصل مفقود أثناء التجميع أو العرض',
      messageAr: 'تعذر الوصول إلى أحد ملفات الصور أو الصوتيات المشار إليها في الكود.',
      suggestionAr: 'تأكد من رفع الملف المطلوب إلى أصول المشروع ومطابقة اسمه لحرفية الكود.',
      line,
      column,
      rawError: message,
    };
  }

  if (/No composition with the ID|Could not find composition|registerRoot/i.test(message)) {
    return {
      code: 'MISSING_COMPOSITION',
      titleAr: 'التركيب مفقود (Composition Error)',
      messageAr: 'لم يتمكن محرك Remotion من العثور على التركيب المطلوب داخل الملف.',
      suggestionAr: 'تأكد من تصدير المكون الرئيسي عبر export default ووجود compositionConfig صحيح.',
      line,
      column,
      rawError: message,
    };
  }

  if (/SyntaxError|Unexpected token|Transform failed|Build failed/i.test(message)) {
    return {
      code: 'INVALID_TSX',
      titleAr: 'خطأ في تجميع كود TSX',
      messageAr: 'يحتوي الكود على خطأ برمجي منع عملية التجميع.',
      suggestionAr: 'راجع تفاصيل الخطأ التقنية أدناه وأصلح السطر المشار إليه.',
      line,
      column,
      rawError: message,
    };
  }

  if (/cannot open shared object file|Failed to launch the browser process|libglib-2\.0\.so\.0|libnss3|libgbm|No usable sandbox/i.test(message)) {
    const libMatch = message.match(/([a-zA-Z0-9_.+-]+\.so(?:\.[0-9]+)*)/);
    return {
      code: 'BROWSER_ENV_ERROR',
      titleAr: 'فشل تشغيل متصفح الرندر (نقص مكتبات النظام)',
      messageAr: libMatch
        ? `تعذر تشغيل Chrome Headless بسبب نقص مكتبة النظام "${libMatch[1]}".`
        : 'تعذر تشغيل Chrome Headless داخل بيئة الخادم بسبب نقص اعتماديات التشغيل.',
      suggestionAr:
        'شغّل سكربت التهيئة (scripts/install-chrome-deps.sh) أو انشر التطبيق باستخدام ملف Dockerfile المرفق الذي يتضمن جميع مكتبات Chrome وFFmpeg.',
      rawError: message,
    };
  }

  if (/ffmpeg|codec|pixel|renderMedia/i.test(message)) {
    return {
      code: 'RENDER_FAILED',
      titleAr: 'خطأ أثناء الرندر أو الترميز (FFmpeg)',
      messageAr: 'توقف محرك الرندر أثناء معالجة الإطارات أو ترميز الفيديو.',
      suggestionAr: 'تأكد من صحة الأبعاد (يفضل أن تكون زوجية مثل 1920×1080) وصحة موارد الوسائط.',
      line,
      column,
      rawError: message,
    };
  }

  return {
    code: 'RENDER_FAILED',
    titleAr: 'فشل عملية الرندر',
    messageAr: message.split('\n')[0] || 'حدث خطأ غير متوقع أثناء تنفيذ الرندر.',
    suggestionAr: 'راجع السجل التقني أدناه وتحقق من الكود وإعدادات الفيديو ثم أعد المحاولة.',
    line,
    column,
    rawError: message,
  };
}
