import {fork, type ChildProcess} from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {RenderJobStatus, VideoSettings} from '../src/types/studio';
import {ROOT_DIR, TEMP_DIR, assertSafeId, safeResolveInside} from './paths';
import {getProject, saveProject} from './projectStore';
import {classifyRuntimeOrBundleError} from './remotionAnalyzer';

interface ActiveJob {
  status: RenderJobStatus;
  worker?: ChildProcess;
  cancelledByUser: boolean;
  listeners: Set<(status: RenderJobStatus) => void>;
}

const jobs = new Map<string, ActiveJob>();

function emitJobUpdate(job: ActiveJob): void {
  const snapshot: RenderJobStatus = {
    ...job.status,
    logs: [...job.status.logs],
  };
  for (const listener of job.listeners) {
    try {
      listener(snapshot);
    } catch {
      // ignore closed listener
    }
  }
}

export function getJobStatus(jobId: string): RenderJobStatus | null {
  return jobs.get(jobId)?.status ?? null;
}

export function subscribeToJob(
  jobId: string,
  listener: (status: RenderJobStatus) => void
): () => void {
  const job = jobs.get(jobId);
  if (!job) {
    return () => {};
  }
  job.listeners.add(listener);
  listener({...job.status, logs: [...job.status.logs]});
  return () => {
    job.listeners.delete(listener);
  };
}

export function cancelRenderJob(jobId: string): boolean {
  const job = jobs.get(jobId);
  if (!job || !job.worker) return false;
  if (
    job.status.phase === 'complete' ||
    job.status.phase === 'error' ||
    job.status.phase === 'cancelled'
  ) {
    return false;
  }

  job.cancelledByUser = true;
  if (job.worker.connected) {
    job.worker.send({type: 'cancel'});
  }
  const timestamp = new Date().toLocaleTimeString('en-GB', {hour12: false});
  job.status.logs.push(`[${timestamp}] تم طلب إلغاء عملية الرندر من قِبل المستخدم.`);
  job.status.phase = 'cancelled';
  job.status.phaseLabelAr = 'تم إلغاء الرندر';
  job.status.finishedAt = new Date().toISOString();
  job.status.error = {
    code: 'CANCELLED',
    titleAr: 'تم إلغاء الرندر',
    messageAr: 'تم إيقاف عملية توليد الفيديو بناءً على طلبك.',
    suggestionAr: 'يمكنك تعديل الكود أو الإعدادات وإعادة تشغيل الرندر في أي وقت.',
  };
  emitJobUpdate(job);

  // Force-kill worker if it does not shut down gracefully within 3 seconds
  const workerRef = job.worker;
  setTimeout(() => {
    if (!workerRef.killed) {
      try {
        workerRef.kill('SIGKILL');
      } catch {
        // ignore
      }
    }
  }, 3000);

  return true;
}

export function startRenderJob(
  projectId: string,
  overrideCode?: string,
  overrideSettings?: VideoSettings
): RenderJobStatus {
  const safeProjectId = assertSafeId(projectId, 'projectId');
  const project = getProject(safeProjectId);
  if (!project) {
    throw new Error('المشروع غير موجود.');
  }

  const code = overrideCode ?? project.code;
  const settings = overrideSettings ?? project.settings;

  // Persist latest code & settings before rendering
  saveProject(safeProjectId, {code, settings});

  const jobId = `job-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
  const job: ActiveJob = {
    status: {
      jobId,
      projectId: safeProjectId,
      phase: 'validating',
      phaseLabelAr: 'جارٍ التحقق من كود TSX والأصول...',
      progress: 0,
      logs: [],
      startedAt: new Date().toISOString(),
    },
    cancelledByUser: false,
    listeners: new Set(),
  };

  jobs.set(jobId, job);

  const workerPath = path.resolve(ROOT_DIR, 'server', 'renderWorker.ts');
  const worker = fork(workerPath, [], {
    cwd: ROOT_DIR,
    execArgv: process.execArgv,
    env: process.env,
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  job.worker = worker;

  let stderrTail = '';
  worker.stdout?.on('data', () => {
    // Drain stdout so child process never blocks on pipe buffer
  });
  worker.stderr?.on('data', (chunk: Buffer) => {
    const text = chunk.toString('utf8');
    stderrTail = (stderrTail + text).slice(-2500);
  });

  worker.on('message', (msg: {type?: string; status?: RenderJobStatus}) => {
    if (msg?.type === 'update' && msg.status) {
      if (job.cancelledByUser && msg.status.phase !== 'cancelled') {
        return;
      }
      job.status = msg.status;
      emitJobUpdate(job);
    }
  });

  worker.on('exit', (exitCode, signal) => {
    job.worker = undefined;
    // Cleanup ephemeral dir if worker crashed before finally
    try {
      const tempJobDir = safeResolveInside(TEMP_DIR, jobId);
      if (fs.existsSync(tempJobDir)) {
        fs.rmSync(tempJobDir, {recursive: true, force: true});
      }
    } catch {
      // ignore
    }

    if (
      job.cancelledByUser ||
      job.status.phase === 'complete' ||
      job.status.phase === 'error' ||
      job.status.phase === 'cancelled'
    ) {
      return;
    }

    const reason = stderrTail.trim() || `Worker exited unexpectedly (code=${exitCode}, signal=${signal})`;
    const structured = classifyRuntimeOrBundleError(new Error(reason), code);
    job.status.phase = 'error';
    job.status.phaseLabelAr = structured.titleAr;
    job.status.error = structured;
    job.status.finishedAt = new Date().toISOString();
    const timestamp = new Date().toLocaleTimeString('en-GB', {hour12: false});
    job.status.logs.push(`[${timestamp}] خطأ [${structured.code}]: ${structured.messageAr}`);
    if (structured.rawError) {
      job.status.logs.push(`[${timestamp}] ${structured.rawError}`);
    }
    emitJobUpdate(job);
  });

  worker.send({
    type: 'start',
    payload: {
      jobId,
      projectId: safeProjectId,
      code,
      settings,
    },
  });

  return {...job.status, logs: [...job.status.logs]};
}
