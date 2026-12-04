import React, {useState} from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  Loader2,
  RotateCw,
  Terminal,
} from 'lucide-react';
import type {RenderJobStatus, StructuredRenderError} from '../types/studio';

interface RenderStatusBarProps {
  job: RenderJobStatus | null;
  previewError: StructuredRenderError | null;
  onJumpToLine: (line: number) => void;
  onRetryRender: () => void;
  onViewMp4: () => void;
}

export const RenderStatusBar: React.FC<RenderStatusBarProps> = ({
  job,
  previewError,
  onJumpToLine,
  onRetryRender,
  onViewMp4,
}) => {
  const [drawerOpen, setDrawerOpen] = useState(false);

  const activeError: StructuredRenderError | null =
    job?.phase === 'error' && job.error ? job.error : previewError;

  const isActiveRender =
    job &&
    (job.phase === 'validating' ||
      job.phase === 'preparing' ||
      job.phase === 'bundling' ||
      job.phase === 'selecting' ||
      job.phase === 'rendering' ||
      job.phase === 'encoding');

  const isComplete = job?.phase === 'complete' && job.result && !activeError;
  const progress = job?.progress ?? 0;

  return (
    <footer className="shrink-0 border-t border-slate-800/90 bg-[#0F131C]">
      {/* Expandable Error & Logs Drawer */}
      {(drawerOpen || activeError) && (
        <div className="border-b border-slate-800/80 bg-[#0B0E14] px-5 py-3.5 max-h-60 overflow-y-auto space-y-3">
          {activeError && (
            <div className="rounded-lg border border-red-500/30 bg-red-950/20 p-3.5 space-y-2">
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-start gap-2.5 min-w-0">
                  <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-semibold text-red-200">
                        {activeError.titleAr}
                      </span>
                      <span className="text-[11px] font-mono text-red-400/80">
                        {activeError.code}
                      </span>
                      {activeError.line && (
                        <button
                          type="button"
                          onClick={() => onJumpToLine(activeError.line!)}
                          className="text-[11px] font-mono-tabular text-amber-300 hover:text-amber-200 underline underline-offset-2 cursor-pointer"
                        >
                          الانتقال إلى السطر {activeError.line}
                        </button>
                      )}
                    </div>
                    <p className="text-xs text-slate-200 leading-relaxed">
                      {activeError.messageAr}
                    </p>
                    <p className="text-[11px] text-slate-400 leading-relaxed">
                      <strong className="text-slate-300">طريقة الإصلاح: </strong>
                      {activeError.suggestionAr}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={onRetryRender}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-red-600 hover:bg-red-500 text-white rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  <span>إعادة الرندر</span>
                </button>
              </div>

              {activeError.rawError && (
                <pre
                  dir="ltr"
                  className="mt-2 p-2.5 rounded bg-[#07090E] border border-slate-800/80 text-[11px] font-mono text-red-300/90 overflow-x-auto whitespace-pre-wrap"
                >
                  {activeError.rawError}
                </pre>
              )}
            </div>
          )}

          {job && job.logs.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold text-slate-400">سجل التشغيل الفعلي (Render Logs)</div>
              <pre
                dir="ltr"
                className="p-2.5 rounded bg-[#07090E] border border-slate-800/80 text-[11px] font-mono text-slate-300 max-h-32 overflow-y-auto whitespace-pre-wrap leading-relaxed"
              >
                {job.logs.join('\n')}
              </pre>
            </div>
          )}
        </div>
      )}

      {/* Main Bottom Status Bar */}
      <div className="h-11 px-5 flex items-center justify-between gap-4 text-xs">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          {isActiveRender ? (
            <>
              <Loader2 className="w-4 h-4 text-indigo-400 animate-spin shrink-0" />
              <span className="text-slate-200 font-medium truncate">{job.phaseLabelAr}</span>
              <div className="w-44 h-1.5 bg-slate-800 rounded-full overflow-hidden shrink-0">
                <div
                  className="h-full bg-indigo-500 transition-[width] duration-200"
                  style={{width: `${progress}%`}}
                />
              </div>
              <span className="text-[11px] font-mono-tabular text-indigo-300 shrink-0">
                {progress}%
              </span>
            </>
          ) : activeError ? (
            <>
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
              <span className="text-red-300 font-medium truncate">{activeError.titleAr}</span>
            </>
          ) : isComplete && job.result ? (
            <>
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span className="text-emerald-300 font-medium truncate">
                اكتمل تصدير {job.result.fileName} ({(job.result.size / (1024 * 1024)).toFixed(2)} MB)
              </span>
            </>
          ) : (
            <span className="text-slate-400 truncate">
              جاهز للتشغيل · Remotion Renderer + FFmpeg
            </span>
          )}
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {isComplete && job.result && (
            <>
              <button
                type="button"
                onClick={onViewMp4}
                className="text-xs font-medium text-slate-300 hover:text-white underline underline-offset-4 cursor-pointer whitespace-nowrap"
              >
                مشاهدة الفيديو
              </button>
              <a
                href={job.result.downloadUrl}
                download={job.result.fileName}
                className="inline-flex items-center gap-1.5 px-3 py-1 bg-emerald-600/20 hover:bg-emerald-600/35 text-emerald-300 rounded text-xs font-medium transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>تحميل MP4</span>
              </a>
            </>
          )}

          <button
            type="button"
            onClick={() => setDrawerOpen((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-slate-400 hover:text-slate-200 hover:bg-slate-800 rounded transition-colors cursor-pointer whitespace-nowrap"
          >
            <Terminal className="w-3.5 h-3.5" />
            <span>السجل والأخطاء</span>
            {drawerOpen ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronUp className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>
    </footer>
  );
};
