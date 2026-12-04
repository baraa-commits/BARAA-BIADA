import React, {Component, useEffect, useMemo, useRef, useState} from 'react';
import {Player, type PlayerRef} from '@remotion/player';
import {
  AlertTriangle,
  Download,
  Film,
  MonitorPlay,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
} from 'lucide-react';
import type {
  CompositionConfig,
  PreviewQuality,
  RenderRecord,
  StructuredRenderError,
  VideoQualityPreset,
  VideoSettings,
} from '../types/studio';

interface ErrorBoundaryProps {
  resetKey: string;
  onError: (err: Error) => void;
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class PreviewErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {hasError: false, message: ''};

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {hasError: true, message: error.message};
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({hasError: false, message: ''});
    }
  }

  componentDidCatch(error: Error) {
    this.props.onError(error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-[#0B0E14] text-red-300 space-y-2">
          <AlertTriangle className="w-7 h-7 text-red-400" />
          <div className="text-xs font-semibold">خطأ أثناء تنفيذ المكون في المعاينة الحية</div>
          <div className="text-[11px] font-mono text-red-200/80 max-w-md break-words">
            {this.state.message}
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

interface PreviewAndSettingsPaneProps {
  projectId: string;
  LiveComponent: React.ComponentType<Record<string, unknown>> | null;
  compileKey: string;
  detectedConfig: CompositionConfig | null;
  settings: VideoSettings;
  onChangeSettings: (next: VideoSettings) => void;
  previewError: StructuredRenderError | null;
  autoRefresh: boolean;
  onToggleAutoRefresh: (val: boolean) => void;
  activeMp4: RenderRecord | null;
  viewMode: 'live' | 'mp4';
  onChangeViewMode: (mode: 'live' | 'mp4') => void;
  onRuntimePreviewError: (err: Error) => void;
}

export const PreviewAndSettingsPane: React.FC<PreviewAndSettingsPaneProps> = ({
  LiveComponent,
  compileKey,
  detectedConfig,
  settings,
  onChangeSettings,
  previewError,
  autoRefresh,
  onToggleAutoRefresh,
  activeMp4,
  viewMode,
  onChangeViewMode,
  onRuntimePreviewError,
}) => {
  const playerRef = useRef<PlayerRef>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentFrame, setCurrentFrame] = useState(0);
  const [jumpFrameInput, setJumpFrameInput] = useState('0');
  const [previewQuality, setPreviewQuality] = useState<PreviewQuality>(1);
  const [showSettings, setShowSettings] = useState(true);

  const effectiveWidth =
    settings.resolutionMode === 'code'
      ? detectedConfig?.width || settings.width || 1920
      : settings.width || 1920;

  const effectiveHeight =
    settings.resolutionMode === 'code'
      ? detectedConfig?.height || settings.height || 1080
      : settings.height || 1080;

  const effectiveFps =
    settings.fpsMode === 'code'
      ? detectedConfig?.fps || settings.fps || 30
      : settings.fps || 30;

  const effectiveDurationSec =
    settings.durationMode === 'code'
      ? detectedConfig?.durationInSeconds || settings.durationInSeconds || 5
      : settings.durationInSeconds || 5;

  const effectiveDurationFrames = Math.max(1, Math.round(effectiveDurationSec * effectiveFps));

  // Keep currentFrame within valid bounds when composition changes
  useEffect(() => {
    if (currentFrame >= effectiveDurationFrames) {
      setCurrentFrame(0);
      playerRef.current?.seekTo(0);
    }
  }, [effectiveDurationFrames, currentFrame]);

  // Listen to Remotion Player events cleanly
  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;

    const onFrame = (e: {detail: {frame: number}}) => {
      setCurrentFrame(e.detail.frame);
      setJumpFrameInput(String(e.detail.frame));
    };
    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);
    const onEnded = () => setIsPlaying(false);

    player.addEventListener('frameupdate', onFrame);
    player.addEventListener('play', onPlay);
    player.addEventListener('pause', onPause);
    player.addEventListener('ended', onEnded);

    return () => {
      player.removeEventListener('frameupdate', onFrame);
      player.removeEventListener('play', onPlay);
      player.removeEventListener('pause', onPause);
      player.removeEventListener('ended', onEnded);
    };
  }, [LiveComponent, compileKey, viewMode]);

  const togglePlay = () => {
    const player = playerRef.current;
    if (!player) return;
    if (isPlaying) {
      player.pause();
    } else {
      player.play();
    }
  };

  const handleReplay = () => {
    const player = playerRef.current;
    if (!player) return;
    player.seekTo(0);
    player.play();
  };

  const handleSeek = (frame: number) => {
    const clamped = Math.max(0, Math.min(effectiveDurationFrames - 1, frame));
    setCurrentFrame(clamped);
    setJumpFrameInput(String(clamped));
    playerRef.current?.seekTo(clamped);
  };

  const handleJumpSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const num = parseInt(jumpFrameInput, 10);
    if (!Number.isNaN(num)) {
      handleSeek(num);
    }
  };

  const timeString = useMemo(() => {
    const secs = currentFrame / effectiveFps;
    const totalSecs = effectiveDurationFrames / effectiveFps;
    return `${secs.toFixed(2)}ث / ${totalSecs.toFixed(2)}ث`;
  }, [currentFrame, effectiveFps, effectiveDurationFrames]);

  const playerRenderScaleWidth = Math.max(16, Math.round(effectiveWidth * previewQuality));
  const playerRenderScaleHeight = Math.max(16, Math.round(effectiveHeight * previewQuality));

  const applyResolutionPreset = (mode: VideoSettings['resolutionMode']) => {
    if (mode === '1920x1080') {
      onChangeSettings({...settings, resolutionMode: mode, width: 1920, height: 1080});
    } else if (mode === '1080x1920') {
      onChangeSettings({...settings, resolutionMode: mode, width: 1080, height: 1920});
    } else if (mode === '1080x1080') {
      onChangeSettings({...settings, resolutionMode: mode, width: 1080, height: 1080});
    } else {
      onChangeSettings({
        ...settings,
        resolutionMode: 'code',
        width: detectedConfig?.width || 1920,
        height: detectedConfig?.height || 1080,
      });
    }
  };

  return (
    <aside className="w-[460px] xl:w-[500px] shrink-0 border-r border-slate-800/80 bg-[#0F131C] flex flex-col min-h-0">
      {/* Top Preview Switcher */}
      <div className="h-11 shrink-0 px-4 border-b border-slate-800/80 bg-[#10141E] flex items-center justify-between gap-2">
        <div className="flex items-center gap-1 p-0.5 bg-[#0B0E14] rounded-md">
          <button
            type="button"
            onClick={() => onChangeViewMode('live')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
              viewMode === 'live'
                ? 'bg-slate-800 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <MonitorPlay className="w-3.5 h-3.5" />
            <span>المعاينة الحية</span>
          </button>

          <button
            type="button"
            onClick={() => onChangeViewMode('mp4')}
            disabled={!activeMp4}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer disabled:opacity-40 ${
              viewMode === 'mp4'
                ? 'bg-slate-800 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Film className="w-3.5 h-3.5" />
            <span>الفيديو MP4</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => setShowSettings((prev) => !prev)}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
            showSettings
              ? 'text-indigo-300 bg-indigo-500/15'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          <span>إعدادات الفيديو</span>
        </button>
      </div>

      {/* Preview Viewport */}
      <div className="p-4 border-b border-slate-800/80 flex flex-col gap-3 shrink-0">
        {viewMode === 'live' ? (
          <>
            <div className="relative w-full aspect-video bg-[#07090E] border border-slate-800/90 rounded-lg overflow-hidden flex items-center justify-center">
              {previewError ? (
                <div className="p-5 text-center space-y-2 max-w-sm">
                  <AlertTriangle className="w-6 h-6 text-red-400 mx-auto" />
                  <div className="text-xs font-semibold text-red-300">
                    {previewError.titleAr}
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    {previewError.messageAr}
                  </p>
                </div>
              ) : LiveComponent ? (
                <PreviewErrorBoundary resetKey={compileKey} onError={onRuntimePreviewError}>
                  <Player
                    ref={playerRef}
                    component={LiveComponent}
                    compositionWidth={playerRenderScaleWidth}
                    compositionHeight={playerRenderScaleHeight}
                    durationInFrames={effectiveDurationFrames}
                    fps={effectiveFps}
                    style={{
                      width: '100%',
                      height: '100%',
                    }}
                    controls={false}
                    loop={false}
                    clickToPlay
                  />
                </PreviewErrorBoundary>
              ) : (
                <div className="text-xs text-slate-500">جارٍ تحضير المعاينة الحية...</div>
              )}
            </div>

            {/* Real Timeline & Transport Controls */}
            <div className="space-y-2.5">
              <div className="flex items-center gap-2">
                <input
                  type="range"
                  min={0}
                  max={Math.max(0, effectiveDurationFrames - 1)}
                  value={currentFrame}
                  onChange={(e) => handleSeek(Number(e.target.value))}
                  className="flex-1 accent-indigo-500 h-1.5 bg-slate-800 rounded-lg cursor-pointer"
                  aria-label="الجدول الزمني للإطارات"
                />
              </div>

              <div className="flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={togglePlay}
                    disabled={!LiveComponent || Boolean(previewError)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-white rounded-md font-medium transition-colors disabled:opacity-40 cursor-pointer"
                  >
                    {isPlaying ? (
                      <>
                        <Pause className="w-3.5 h-3.5" />
                        <span>إيقاف</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5 fill-current" />
                        <span>تشغيل</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handleReplay}
                    disabled={!LiveComponent || Boolean(previewError)}
                    title="إعادة التشغيل من البداية"
                    className="p-1.5 bg-slate-800/80 hover:bg-slate-700 text-slate-300 hover:text-white rounded-md transition-colors disabled:opacity-40 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="text-[11px] text-slate-400 font-mono-tabular">
                  {currentFrame}/{effectiveDurationFrames - 1} · {timeString}
                </div>
              </div>

              {/* Jump to frame + Preview quality + Auto-refresh */}
              <div className="flex items-center justify-between gap-2 pt-1 text-[11px] text-slate-400">
                <form onSubmit={handleJumpSubmit} className="flex items-center gap-1.5">
                  <span>إطار:</span>
                  <input
                    type="number"
                    min={0}
                    max={effectiveDurationFrames - 1}
                    value={jumpFrameInput}
                    onChange={(e) => setJumpFrameInput(e.target.value)}
                    className="w-16 bg-[#0B0E14] border border-slate-800 rounded px-2 py-1 text-[11px] text-slate-200 font-mono-tabular focus:outline-none focus:border-indigo-500"
                  />
                  <button
                    type="submit"
                    className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded transition-colors cursor-pointer"
                  >
                    انتقال
                  </button>
                </form>

                <div className="flex items-center gap-2">
                  <select
                    value={previewQuality}
                    onChange={(e) => setPreviewQuality(Number(e.target.value) as PreviewQuality)}
                    aria-label="جودة المعاينة"
                    className="bg-[#0B0E14] border border-slate-800 rounded px-2 py-1 text-[11px] text-slate-300 focus:outline-none focus:border-indigo-500"
                  >
                    <option value={1}>جودة 100%</option>
                    <option value={0.75}>جودة 75%</option>
                    <option value={0.5}>جودة 50%</option>
                  </select>

                  <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={autoRefresh}
                      onChange={(e) => onToggleAutoRefresh(e.target.checked)}
                      className="accent-indigo-500 rounded"
                    />
                    <span>تلقائي</span>
                  </label>
                </div>
              </div>
            </div>
          </>
        ) : (
          /* Rendered MP4 Playback & Download */
          <div className="space-y-3">
            {activeMp4 ? (
              <>
                <div className="w-full aspect-video bg-[#07090E] border border-slate-800 rounded-lg overflow-hidden flex items-center justify-center">
                  <video
                    key={activeMp4.url}
                    src={activeMp4.url}
                    controls
                    playsInline
                    className="w-full h-full object-contain"
                  />
                </div>
                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400 tabular-nums">
                  <div className="truncate font-mono" dir="ltr">
                    {activeMp4.width}×{activeMp4.height} · {activeMp4.fps}fps ·{' '}
                    {(activeMp4.size / (1024 * 1024)).toFixed(2)} MB
                  </div>
                  <a
                    href={activeMp4.downloadUrl}
                    download={activeMp4.fileName}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>تحميل MP4</span>
                  </a>
                </div>
              </>
            ) : (
              <div className="py-12 text-center text-xs text-slate-500">
                لا يوجد فيديو MP4 مُصدَّر بعد.
              </div>
            )}
          </div>
        )}
      </div>

      {/* Video Settings Panel */}
      {showSettings && (
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold text-slate-200">إعدادات التصدير والتركيب</h2>
            <span className="text-[11px] text-slate-400 font-mono-tabular">
              {effectiveWidth}×{effectiveHeight} · {effectiveFps}fps · {effectiveDurationFrames}f
            </span>
          </div>

          {/* Resolution Presets */}
          <div className="space-y-1.5">
            <label className="block text-[11px] font-medium text-slate-400">الأبعاد (Resolution)</label>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  {id: 'code', label: 'من الكود (تلقائي)'},
                  {id: '1920x1080', label: '1920×1080 (16:9)'},
                  {id: '1080x1920', label: '1080×1920 (9:16)'},
                  {id: '1080x1080', label: '1080×1080 (1:1)'},
                ] as const
              ).map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyResolutionPreset(preset.id)}
                  className={`px-2.5 py-1.5 text-[11px] font-medium rounded-md border text-center transition-colors cursor-pointer ${
                    settings.resolutionMode === preset.id
                      ? 'bg-indigo-600/20 border-indigo-500/60 text-indigo-200'
                      : 'bg-[#0B0E14] border-slate-800 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {/* FPS & Duration Row */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="block text-[11px] font-medium text-slate-400">
                معدل الإطارات (FPS)
              </label>
              <select
                value={settings.fpsMode === 'code' ? 'code' : String(settings.fps)}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === 'code') {
                    onChangeSettings({
                      ...settings,
                      fpsMode: 'code',
                      fps: detectedConfig?.fps || 30,
                    });
                  } else {
                    onChangeSettings({
                      ...settings,
                      fpsMode: 'custom',
                      fps: Number(val),
                    });
                  }
                }}
                className="w-full bg-[#0B0E14] border border-slate-800 rounded-md px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
              >
                <option value="code">من الكود ({detectedConfig?.fps ?? 30} fps)</option>
                <option value="24">24 FPS (سينمائي)</option>
                <option value="30">30 FPS (قياسي)</option>
                <option value="60">60 FPS (سلس)</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-[11px] font-medium text-slate-400">
                المدة بالثواني
              </label>
              <div className="flex items-center gap-1.5">
                <select
                  value={settings.durationMode}
                  onChange={(e) => {
                    const mode = e.target.value as 'code' | 'custom';
                    onChangeSettings({
                      ...settings,
                      durationMode: mode,
                      durationInSeconds:
                        mode === 'code'
                          ? detectedConfig?.durationInSeconds || settings.durationInSeconds
                          : settings.durationInSeconds,
                    });
                  }}
                  className="bg-[#0B0E14] border border-slate-800 rounded-md px-2 py-1.5 text-[11px] text-slate-200 focus:outline-none focus:border-indigo-500"
                >
                  <option value="code">من الكود</option>
                  <option value="custom">مخصص</option>
                </select>
                <input
                  type="number"
                  min={0.5}
                  max={300}
                  step={0.5}
                  disabled={settings.durationMode === 'code'}
                  value={
                    settings.durationMode === 'code'
                      ? effectiveDurationSec
                      : settings.durationInSeconds
                  }
                  onChange={(e) =>
                    onChangeSettings({
                      ...settings,
                      durationMode: 'custom',
                      durationInSeconds: Math.max(0.5, Number(e.target.value) || 1),
                    })
                  }
                  className="w-full bg-[#0B0E14] border border-slate-800 rounded-md px-2.5 py-1.5 text-xs text-slate-200 font-mono-tabular disabled:opacity-50 focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>
          </div>

          {/* Quality & Output Format */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="block text-[11px] font-medium text-slate-400">جودة التصدير</label>
              <select
                value={settings.quality}
                onChange={(e) =>
                  onChangeSettings({
                    ...settings,
                    quality: e.target.value as VideoQualityPreset,
                  })
                }
                className="w-full bg-[#0B0E14] border border-slate-800 rounded-md px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
              >
                <option value="high">عالية جداً (CRF 16)</option>
                <option value="balanced">متوازنة (CRF 21)</option>
                <option value="fast">سريعة (CRF 26)</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-[11px] font-medium text-slate-400">صيغة الإخراج</label>
              <div className="bg-[#0B0E14] border border-slate-800 rounded-md px-2.5 py-1.5 text-xs text-slate-300 font-mono">
                MP4 (H.264 · yuv420p)
              </div>
            </div>
          </div>

          {/* Render Frame Range */}
          <div className="space-y-2 pt-1 border-t border-slate-800/70">
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-medium text-slate-400">نطاق الرندر</label>
              <div className="flex items-center gap-1 p-0.5 bg-[#0B0E14] rounded">
                <button
                  type="button"
                  onClick={() => onChangeSettings({...settings, rangeMode: 'full'})}
                  className={`px-2 py-0.5 text-[11px] rounded cursor-pointer ${
                    settings.rangeMode === 'full'
                      ? 'bg-slate-800 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  كامل الفيديو
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onChangeSettings({
                      ...settings,
                      rangeMode: 'partial',
                      startFrame: 0,
                      endFrame: Math.max(0, effectiveDurationFrames - 1),
                    })
                  }
                  className={`px-2 py-0.5 text-[11px] rounded cursor-pointer ${
                    settings.rangeMode === 'partial'
                      ? 'bg-slate-800 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  جزء محدد
                </button>
              </div>
            </div>

            {settings.rangeMode === 'partial' && (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <span className="block text-[10px] text-slate-500 mb-1">من الإطار</span>
                  <input
                    type="number"
                    min={0}
                    max={effectiveDurationFrames - 1}
                    value={settings.startFrame}
                    onChange={(e) =>
                      onChangeSettings({
                        ...settings,
                        startFrame: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    className="w-full bg-[#0B0E14] border border-slate-800 rounded px-2 py-1 text-xs font-mono-tabular text-slate-200"
                  />
                </div>
                <div>
                  <span className="block text-[10px] text-slate-500 mb-1">إلى الإطار</span>
                  <input
                    type="number"
                    min={0}
                    max={effectiveDurationFrames - 1}
                    value={settings.endFrame}
                    onChange={(e) =>
                      onChangeSettings({
                        ...settings,
                        endFrame: Math.min(
                          effectiveDurationFrames - 1,
                          Math.max(settings.startFrame, Number(e.target.value) || 0)
                        ),
                      })
                    }
                    className="w-full bg-[#0B0E14] border border-slate-800 rounded px-2 py-1 text-xs font-mono-tabular text-slate-200"
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </aside>
  );
};
