import fs from 'fs';
import path from 'path';
import {bundle} from '@remotion/bundler';
import {
  getCompositions,
  makeCancelSignal,
  openBrowser,
  renderMedia,
} from '@remotion/renderer';
import type {
  CompositionConfig,
  RenderJobStatus,
  RenderPhase,
  RenderRecord,
  VideoSettings,
} from '../src/types/studio';
import {
  ensureBrowserRuntimeReady,
  getContainerChromiumOptions,
} from './browserRuntime';
import {ROOT_DIR, TEMP_DIR, safeResolveInside} from './paths';
import {
  getProjectPublicDir,
  getProjectRendersDir,
  saveRenderRecord,
} from './projectStore';
import {analyzeRemotionTsx, classifyRuntimeOrBundleError} from './remotionAnalyzer';

export interface WorkerStartMessage {
  type: 'start';
  payload: {
    jobId: string;
    projectId: string;
    code: string;
    settings: VideoSettings;
  };
}

export interface WorkerCancelMessage {
  type: 'cancel';
}

export type WorkerInboundMessage = WorkerStartMessage | WorkerCancelMessage;

function sendUpdate(status: RenderJobStatus): void {
  if (typeof process.send === 'function') {
    process.send({
      type: 'update',
      status: {
        ...status,
        logs: [...status.logs],
      },
    });
  }
}

function appendLog(status: RenderJobStatus, line: string): void {
  const timestamp = new Date().toLocaleTimeString('en-GB', {hour12: false});
  status.logs.push(`[${timestamp}] ${line}`);
  if (status.logs.length > 200) {
    status.logs.shift();
  }
}

function setPhase(
  status: RenderJobStatus,
  phase: RenderPhase,
  phaseLabelAr: string,
  progress?: number
): void {
  status.phase = phase;
  status.phaseLabelAr = phaseLabelAr;
  if (typeof progress === 'number') {
    status.progress = Math.max(0, Math.min(100, Math.round(progress)));
  }
  sendUpdate(status);
}

function resolveEffectiveComposition(
  parsed: CompositionConfig,
  settings: VideoSettings
): CompositionConfig {
  const width =
    settings.resolutionMode === 'code'
      ? parsed.width
      : settings.width || parsed.width;
  const height =
    settings.resolutionMode === 'code'
      ? parsed.height
      : settings.height || parsed.height;
  const fps =
    settings.fpsMode === 'code'
      ? parsed.fps
      : settings.fps || parsed.fps;
  const durationInSeconds =
    settings.durationMode === 'code'
      ? parsed.durationInSeconds
      : settings.durationInSeconds || parsed.durationInSeconds;

  const durationInFrames = Math.max(1, Math.round(durationInSeconds * fps));

  return {
    ...parsed,
    width: width % 2 === 0 ? width : width + 1,
    height: height % 2 === 0 ? height : height + 1,
    fps,
    durationInSeconds,
    durationInFrames,
  };
}

function crfForQuality(quality: VideoSettings['quality']): number {
  if (quality === 'high') return 16;
  if (quality === 'fast') return 26;
  return 21;
}

let cancelledByUser = false;
let cancelFn: (() => void) | null = null;
let currentStatus: RenderJobStatus | null = null;

process.on('message', (msg: WorkerInboundMessage) => {
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'cancel') {
    cancelledByUser = true;
    cancelFn?.();
    if (currentStatus) {
      appendLog(currentStatus, 'تم طلب إلغاء عملية الرندر من قِبل المستخدم.');
      currentStatus.finishedAt = new Date().toISOString();
      currentStatus.error = {
        code: 'CANCELLED',
        titleAr: 'تم إلغاء الرندر',
        messageAr: 'تم إيقاف عملية توليد الفيديو بناءً على طلبك.',
        suggestionAr: 'يمكنك تعديل الكود أو الإعدادات وإعادة تشغيل الرندر في أي وقت.',
      };
      setPhase(currentStatus, 'cancelled', 'تم إلغاء الرندر', currentStatus.progress);
    }
    return;
  }

  if (msg.type === 'start') {
    void runPipeline(msg.payload).finally(() => {
      setTimeout(() => process.exit(0), 50);
    });
  }
});

async function runPipeline(payload: WorkerStartMessage['payload']): Promise<void> {
  const {jobId, projectId, code, settings} = payload;
  const startTime = Date.now();
  const tempJobDir = safeResolveInside(TEMP_DIR, jobId);
  const publicDir = getProjectPublicDir(projectId);
  const rendersDir = getProjectRendersDir(projectId);
  const {cancelSignal, cancel} = makeCancelSignal();
  cancelFn = cancel;

  const status: RenderJobStatus = {
    jobId,
    projectId,
    phase: 'validating',
    phaseLabelAr: 'جارٍ التحقق من كود TSX والأصول...',
    progress: 0,
    logs: [],
    startedAt: new Date().toISOString(),
  };
  currentStatus = status;

  let browserInstance: Awaited<ReturnType<typeof openBrowser>> | null = null;
  let lastProgressEmitMs = 0;

  try {
    appendLog(status, 'بدء فحص كود TSX واستخراج إعدادات التركيب (Composition)...');
    setPhase(status, 'validating', 'جارٍ فحص كود TSX والتحقق من الأصول...', 3);

    const analysis = await analyzeRemotionTsx(code, publicDir);
    if (!analysis.ok || !analysis.config) {
      status.error = analysis.error!;
      status.finishedAt = new Date().toISOString();
      appendLog(status, `فشل التحقق: ${analysis.error?.titleAr} — ${analysis.error?.messageAr}`);
      setPhase(status, 'error', analysis.error?.titleAr || 'فشل التحقق من الكود', 0);
      return;
    }

    const effective = resolveEffectiveComposition(analysis.config, settings);
    appendLog(
      status,
      `تم اكتشاف التركيب "${effective.id}": ${effective.width}×${effective.height} @ ${effective.fps}fps (${effective.durationInFrames} إطار)`
    );

    let frameRange: [number, number] | null = null;
    if (settings.rangeMode === 'partial') {
      const startF = Math.max(0, Math.min(effective.durationInFrames - 1, Math.round(settings.startFrame)));
      const endF = Math.max(startF, Math.min(effective.durationInFrames - 1, Math.round(settings.endFrame)));
      frameRange = [startF, endF];
      appendLog(status, `تحديد نطاق الإطارات: من ${startF} إلى ${endF}`);
    }

    setPhase(status, 'preparing', 'جارٍ تجهيز مشروع Remotion المؤقت والأصول...', 8);
    const srcDir = path.join(tempJobDir, 'src');
    fs.mkdirSync(srcDir, {recursive: true});
    fs.mkdirSync(rendersDir, {recursive: true});

    const targetNodeModules = path.join(tempJobDir, 'node_modules');
    const sourceNodeModules = path.join(ROOT_DIR, 'node_modules');
    if (!fs.existsSync(targetNodeModules)) {
      fs.symlinkSync(sourceNodeModules, targetNodeModules, 'dir');
    }

    const userCodePath = path.join(srcDir, 'UserCode.tsx');
    fs.writeFileSync(userCodePath, code, 'utf8');

    let entryPointPath: string;
    if (analysis.config.hasRegisterRoot) {
      entryPointPath = userCodePath;
      appendLog(status, 'تم اكتشاف registerRoot مدمج داخل الملف.');
    } else {
      const rootTsxPath = path.join(srcDir, 'Root.tsx');
      const indexTsPath = path.join(srcDir, 'index.ts');
      const namedComp = analysis.config.componentName || '';

      fs.writeFileSync(
        rootTsxPath,
        `import React from 'react';
import {Composition} from 'remotion';
import * as UserModule from './UserCode';

const mod = UserModule as Record<string, unknown>;
const TargetComp =
  (mod.default as React.ComponentType<any>) ||
  (${namedComp ? `mod[${JSON.stringify(namedComp)}]` : 'undefined'} as React.ComponentType<any>) ||
  (Object.values(mod).find((v) => typeof v === 'function') as React.ComponentType<any>);

export const RemotionRoot: React.FC = () => {
  if (!TargetComp) {
    throw new Error('Could not resolve a React component export from composition.tsx');
  }
  return (
    <Composition
      id=${JSON.stringify(effective.id)}
      component={TargetComp}
      durationInFrames={${effective.durationInFrames}}
      fps={${effective.fps}}
      width={${effective.width}}
      height={${effective.height}}
    />
  );
};
`,
        'utf8'
      );

      fs.writeFileSync(
        indexTsPath,
        `import {registerRoot} from 'remotion';
import {RemotionRoot} from './Root';

registerRoot(RemotionRoot);
`,
        'utf8'
      );
      entryPointPath = indexTsPath;
    }

    setPhase(status, 'bundling', 'جارٍ تجميع المشروع عبر Remotion Bundler...', 12);
    appendLog(status, 'تشغيل Webpack/Remotion Bundler...');

    const bundleLocation = await bundle({
      entryPoint: entryPointPath,
      publicDir: fs.existsSync(publicDir) ? publicDir : undefined,
      outDir: path.join(tempJobDir, 'bundle'),
      enableCaching: false,
      onProgress: (bundleProgress) => {
        if (cancelledByUser) return;
        const pct = 12 + bundleProgress * 0.23;
        const now = Date.now();
        if (now - lastProgressEmitMs > 150 || bundleProgress >= 100) {
          lastProgressEmitMs = now;
          setPhase(
            status,
            'bundling',
            `جارٍ تجميع الحزمة البرمجية (${Math.round(bundleProgress)}%)...`,
            pct
          );
        }
      },
    });

    if (cancelledByUser) return;

    setPhase(status, 'selecting', 'جارٍ التحقق من متصفح Chrome Headless وتهيئته...', 37);
    const browserInfo = await ensureBrowserRuntimeReady((msg) => appendLog(status, msg));
    appendLog(
      status,
      `متصفح الرندر جاهز (${browserInfo.chromeMode}): ${browserInfo.executablePath}`
    );

    const chromiumOptions = getContainerChromiumOptions();

    if (cancelledByUser) return;

    browserInstance = await openBrowser('chrome', {
      browserExecutable: browserInfo.executablePath,
      chromeMode: browserInfo.chromeMode,
      chromiumOptions,
    });

    if (cancelledByUser) return;

    setPhase(status, 'selecting', 'جارٍ قراءة بيانات التركيب من المتصفح...', 39);
    const compositions = await getCompositions(bundleLocation, {
      puppeteerInstance: browserInstance,
      browserExecutable: browserInfo.executablePath,
      chromeMode: browserInfo.chromeMode,
      chromiumOptions,
    });

    let composition =
      compositions.find((c) => c.id === effective.id) || compositions[0];

    if (!composition) {
      throw new Error(`No composition with the ID "${effective.id}" found.`);
    }

    composition = {
      ...composition,
      width: effective.width,
      height: effective.height,
      fps: effective.fps,
      durationInFrames: effective.durationInFrames,
    };

    const totalRenderFrames = frameRange
      ? frameRange[1] - frameRange[0] + 1
      : composition.durationInFrames;

    status.totalFrames = totalRenderFrames;
    status.renderedFrames = 0;
    status.encodedFrames = 0;

    const renderId = `render-${Date.now()}`;
    const fileName = `${effective.id}-${Date.now()}.mp4`;
    const outputLocation = safeResolveInside(rendersDir, fileName);

    appendLog(status, `بدء الرندر الحقيقي (${totalRenderFrames} إطار) إلى ${fileName}...`);
    setPhase(status, 'rendering', `جارٍ رندر الإطارات (0 / ${totalRenderFrames})...`, 40);

    await renderMedia({
      composition,
      serveUrl: bundleLocation,
      puppeteerInstance: browserInstance,
      codec: 'h264',
      pixelFormat: 'yuv420p',
      crf: crfForQuality(settings.quality),
      outputLocation,
      frameRange,
      overwrite: true,
      cancelSignal,
      browserExecutable: browserInfo.executablePath,
      chromeMode: browserInfo.chromeMode,
      chromiumOptions,
      onBrowserLog: (log) => {
        if (log.type === 'error') {
          appendLog(status, `[Browser Error] ${log.text}`);
        }
      },
      onProgress: ({renderedFrames, encodedFrames, stitchStage, progress}) => {
        if (cancelledByUser) return;
        status.renderedFrames = renderedFrames;
        status.encodedFrames = encodedFrames;
        const overallPct = 40 + progress * 60;
        const now = Date.now();

        if (stitchStage === 'muxing') {
          setPhase(status, 'encoding', 'جارٍ دمج الصوت والصورة عبر FFmpeg (Muxing)...', overallPct);
        } else if (now - lastProgressEmitMs > 150 || progress >= 1) {
          lastProgressEmitMs = now;
          setPhase(
            status,
            'rendering',
            `رندر الإطارات: ${renderedFrames}/${totalRenderFrames} · ترميز: ${encodedFrames}/${totalRenderFrames}`,
            overallPct
          );
        }
      },
    });

    if (cancelledByUser) {
      if (fs.existsSync(outputLocation)) fs.unlinkSync(outputLocation);
      return;
    }

    if (!fs.existsSync(outputLocation)) {
      throw new Error('لم يتم إنشاء ملف الفيديو النهائي MP4.');
    }

    const stat = fs.statSync(outputLocation);
    if (stat.size === 0) {
      throw new Error('تم إنشاء ملف MP4 بحجم 0 بايت؛ فشل الترميز.');
    }

    const renderTimeMs = Date.now() - startTime;
    const record: RenderRecord = {
      id: renderId,
      fileName,
      url: `/api/projects/${encodeURIComponent(projectId)}/renders/${encodeURIComponent(fileName)}`,
      downloadUrl: `/api/projects/${encodeURIComponent(projectId)}/renders/${encodeURIComponent(fileName)}?download=1`,
      size: stat.size,
      width: composition.width,
      height: composition.height,
      fps: composition.fps,
      durationInFrames: totalRenderFrames,
      durationInSeconds: Number((totalRenderFrames / composition.fps).toFixed(2)),
      createdAt: new Date().toISOString(),
      renderTimeMs,
    };

    saveRenderRecord(projectId, record);
    status.result = record;
    status.finishedAt = new Date().toISOString();
    appendLog(
      status,
      `اكتمل الرندر بنجاح خلال ${(renderTimeMs / 1000).toFixed(1)} ثانية (${(stat.size / (1024 * 1024)).toFixed(2)} MB).`
    );
    setPhase(status, 'complete', 'اكتمل تصدير الفيديو MP4 بنجاح', 100);
  } catch (err) {
    if (cancelledByUser) return;
    const structured = classifyRuntimeOrBundleError(err, code);
    status.error = structured;
    status.finishedAt = new Date().toISOString();
    appendLog(status, `خطأ [${structured.code}]: ${structured.messageAr}`);
    if (structured.rawError) {
      appendLog(status, structured.rawError);
    }
    setPhase(status, 'error', structured.titleAr, status.progress);
  } finally {
    if (browserInstance) {
      try {
        await browserInstance.close({silent: true});
      } catch {
        // ignore close error
      }
    }
    try {
      if (fs.existsSync(tempJobDir)) {
        fs.rmSync(tempJobDir, {recursive: true, force: true});
      }
    } catch {
      // ignore cleanup error
    }
  }
}
