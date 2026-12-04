import React, {useCallback, useEffect, useRef, useState} from 'react';
import {CodeEditorPane, type CodeEditorHandle} from './components/CodeEditorPane';
import {PreviewAndSettingsPane} from './components/PreviewAndSettingsPane';
import {ProjectSidebar} from './components/ProjectSidebar';
import {RenderStatusBar} from './components/RenderStatusBar';
import {TopBar} from './components/TopBar';
import type {
  CompilePreviewResponse,
  CompositionConfig,
  ProjectDetail,
  ProjectSummary,
  RenderJobStatus,
  RenderRecord,
  StructuredRenderError,
  VideoSettings,
} from './types/studio';
import type {StarterTemplate} from '../server/templates';
import {loadCompiledComposition} from './utils/liveModuleLoader';

export default function App() {
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [templates, setTemplates] = useState<StarterTemplate[]>([]);
  const [activeProject, setActiveProject] = useState<ProjectDetail | null>(null);
  const [code, setCode] = useState('');
  const [settings, setSettings] = useState<VideoSettings>({
    resolutionMode: 'code',
    width: 1920,
    height: 1080,
    fpsMode: 'code',
    fps: 30,
    durationMode: 'code',
    durationInSeconds: 5,
    quality: 'balanced',
    outputFormat: 'mp4',
    rangeMode: 'full',
    startFrame: 0,
    endFrame: 149,
  });

  const [isDirty, setIsDirty] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  // Live preview state
  const [detectedConfig, setDetectedConfig] = useState<CompositionConfig | null>(null);
  const [LiveComponent, setLiveComponent] = useState<React.ComponentType<
    Record<string, unknown>
  > | null>(null);
  const [compileKey, setCompileKey] = useState('init');
  const [isCompilingPreview, setIsCompilingPreview] = useState(false);
  const [previewError, setPreviewError] = useState<StructuredRenderError | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(true);

  // Render job & MP4 state
  const [renderJob, setRenderJob] = useState<RenderJobStatus | null>(null);
  const [viewMode, setViewMode] = useState<'live' | 'mp4'>('live');
  const [activeMp4, setActiveMp4] = useState<RenderRecord | null>(null);

  const editorHandleRef = useRef<CodeEditorHandle>(null);
  const sseRef = useRef<EventSource | null>(null);

  const compilePreview = useCallback(
    async (projectId: string, sourceCode: string) => {
      setIsCompilingPreview(true);
      try {
        const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/compile-preview`, {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({code: sourceCode}),
        });
        const data = (await res.json()) as CompilePreviewResponse;

        if (!data.ok || !data.bundledCode || !data.config) {
          setPreviewError(
            data.error || {
              code: 'INVALID_TSX',
              titleAr: 'فشل تجميع المعاينة',
              messageAr: 'حدث خطأ أثناء تحليل كود TSX.',
              suggestionAr: 'تحقق من صحة الكود في المحرر.',
            }
          );
          setLiveComponent(null);
          return;
        }

        const loaded = loadCompiledComposition(
          data.bundledCode,
          projectId,
          data.config.componentName
        );
        setDetectedConfig(data.config);
        setLiveComponent(() => loaded.Component);
        setPreviewError(null);
        setCompileKey(`${projectId}-${Date.now()}`);
      } catch (err) {
        setPreviewError({
          code: 'INVALID_TSX',
          titleAr: 'خطأ في تشغيل المعاينة',
          messageAr: err instanceof Error ? err.message : 'تعذر تحميل المكون للمعاينة.',
          suggestionAr: 'تأكد من وجود تصدير export default صحيح للمكون.',
        });
        setLiveComponent(null);
      } finally {
        setIsCompilingPreview(false);
      }
    },
    []
  );

  const loadProject = useCallback(
    async (projectId: string) => {
      const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}`);
      if (!res.ok) return;
      const {project} = (await res.json()) as {project: ProjectDetail};
      setActiveProject(project);
      setCode(project.code);
      setSettings(project.settings);
      setActiveMp4(project.lastRender ?? project.renders[0] ?? null);
      setIsDirty(false);
      setViewMode('live');
      await compilePreview(project.id, project.code);
    },
    [compilePreview]
  );

  const refreshProjectsList = useCallback(async () => {
    const res = await fetch('/api/projects');
    if (!res.ok) return [];
    const {projects: list} = (await res.json()) as {projects: ProjectSummary[]};
    setProjects(list);
    return list;
  }, []);

  // Initial boot
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [projRes, tplRes] = await Promise.all([
          fetch('/api/projects'),
          fetch('/api/templates'),
        ]);
        if (!active) return;

        const projData = (await projRes.json()) as {projects: ProjectSummary[]};
        const tplData = (await tplRes.json()) as {templates: StarterTemplate[]};

        setProjects(projData.projects || []);
        setTemplates(tplData.templates || []);

        if (projData.projects?.length > 0) {
          await loadProject(projData.projects[0].id);
        }
      } finally {
        if (active) setIsLoading(false);
      }
    })();

    return () => {
      active = false;
      sseRef.current?.close();
    };
  }, [loadProject]);

  // Debounced auto-refresh preview when code changes
  useEffect(() => {
    if (!activeProject || !autoRefresh) return;
    const timer = setTimeout(() => {
      void compilePreview(activeProject.id, code);
    }, 550);
    return () => clearTimeout(timer);
  }, [code, activeProject, autoRefresh, compilePreview]);

  const handleSaveProject = useCallback(async () => {
    if (!activeProject) return;
    setIsSaving(true);
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(activeProject.id)}`, {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({code, settings}),
      });
      if (res.ok) {
        const {project} = (await res.json()) as {project: ProjectDetail};
        setActiveProject(project);
        setIsDirty(false);
        await refreshProjectsList();
      }
    } finally {
      setIsSaving(false);
    }
  }, [activeProject, code, settings, refreshProjectsList]);

  const handleSettingsChange = useCallback(
    async (next: VideoSettings) => {
      setSettings(next);
      setIsDirty(true);
      if (activeProject) {
        await fetch(`/api/projects/${encodeURIComponent(activeProject.id)}`, {
          method: 'PUT',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({settings: next}),
        });
      }
    },
    [activeProject]
  );

  const handleStartRender = useCallback(async () => {
    if (!activeProject) return;

    sseRef.current?.close();
    setPreviewError(null);

    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(activeProject.id)}/render`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({code, settings}),
      });

      const data = (await res.json()) as {job?: RenderJobStatus; error?: string};
      if (!res.ok || !data.job) {
        setPreviewError({
          code: 'RENDER_FAILED',
          titleAr: 'تعذر بدء الرندر',
          messageAr: data.error || 'فشل إرسال طلب الرندر إلى الخادم.',
          suggestionAr: 'تحقق من اتصال الخادم وصحة المشروع ثم أعد المحاولة.',
        });
        return;
      }

      const jobId = data.job.jobId;
      const targetProjectId = activeProject.id;
      setIsDirty(false);
      setRenderJob(data.job);

      let settled = false;
      let pollTimer: number | null = null;

      const handleUpdate = (update: RenderJobStatus, es?: EventSource) => {
        setRenderJob(update);
        if (update.phase === 'complete' && update.result) {
          settled = true;
          if (pollTimer !== null) window.clearInterval(pollTimer);
          es?.close();
          setActiveMp4(update.result);
          setViewMode('mp4');
          void loadProject(targetProjectId);
          void refreshProjectsList();
        } else if (update.phase === 'error' || update.phase === 'cancelled') {
          settled = true;
          if (pollTimer !== null) window.clearInterval(pollTimer);
          es?.close();
        }
      };

      const es = new EventSource(`/api/renders/jobs/${encodeURIComponent(jobId)}/stream`);
      sseRef.current = es;

      es.onmessage = (event) => {
        try {
          const update = JSON.parse(event.data) as RenderJobStatus;
          handleUpdate(update, es);
        } catch {
          // ignore parse error
        }
      };

      es.onerror = () => {
        es.close();
        if (settled || pollTimer !== null) return;
        // Fallback polling if SSE disconnects behind a proxy
        pollTimer = window.setInterval(async () => {
          try {
            const pollRes = await fetch(`/api/renders/jobs/${encodeURIComponent(jobId)}`);
            if (!pollRes.ok) {
              if (pollTimer !== null) window.clearInterval(pollTimer);
              return;
            }
            const pollData = (await pollRes.json()) as {job?: RenderJobStatus};
            if (pollData.job) {
              handleUpdate(pollData.job);
            }
          } catch {
            // keep retrying transiently
          }
        }, 1200);
      };
    } catch (err) {
      setPreviewError({
        code: 'RENDER_FAILED',
        titleAr: 'تعذر الاتصال بخادم الرندر',
        messageAr: err instanceof Error ? err.message : 'حدث خطأ في الشبكة أثناء بدء التصدير.',
        suggestionAr: 'تأكد من عمل الخادم ثم اضغط على «إعادة الرندر».',
      });
    }
  }, [activeProject, code, settings, loadProject, refreshProjectsList]);

  const handleCancelRender = useCallback(async () => {
    if (!renderJob) return;
    await fetch(`/api/renders/jobs/${encodeURIComponent(renderJob.jobId)}/cancel`, {
      method: 'POST',
    });
  }, [renderJob]);

  // Keyboard shortcuts: Ctrl+S (Save) and Ctrl+Enter (Render)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void handleSaveProject();
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        void handleStartRender();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleSaveProject, handleStartRender]);

  const handleOpenTsxFile = async (file: File) => {
    const text = await file.text();
    setCode(text);
    setIsDirty(true);
    if (activeProject) {
      await compilePreview(activeProject.id, text);
    }
  };

  const handleCreateProject = async (params: {name: string; templateId: string}) => {
    const res = await fetch('/api/projects', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(params),
    });
    if (res.ok) {
      const {project} = (await res.json()) as {project: ProjectDetail};
      await refreshProjectsList();
      await loadProject(project.id);
    }
  };

  const handleDuplicateProject = async (projectId: string) => {
    const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/duplicate`, {
      method: 'POST',
    });
    if (res.ok) {
      const {project} = (await res.json()) as {project: ProjectDetail};
      await refreshProjectsList();
      await loadProject(project.id);
    }
  };

  const handleDeleteProject = async (projectId: string) => {
    const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      const nextList = await refreshProjectsList();
      if (activeProject?.id === projectId && nextList.length > 0) {
        await loadProject(nextList[0].id);
      }
    }
  };

  const handleUploadAssets = async (files: FileList) => {
    if (!activeProject) return;
    const form = new FormData();
    Array.from(files).forEach((f) => form.append('files', f));
    const res = await fetch(`/api/projects/${encodeURIComponent(activeProject.id)}/assets`, {
      method: 'POST',
      body: form,
    });
    if (res.ok) {
      await loadProject(activeProject.id);
      await refreshProjectsList();
    }
  };

  const handleDeleteAsset = async (fileName: string) => {
    if (!activeProject) return;
    const res = await fetch(
      `/api/projects/${encodeURIComponent(activeProject.id)}/assets/${encodeURIComponent(fileName)}`,
      {method: 'DELETE'}
    );
    if (res.ok) {
      await loadProject(activeProject.id);
      await refreshProjectsList();
    }
  };

  const handleExportProject = () => {
    if (!activeProject) return;
    window.location.href = `/api/projects/${encodeURIComponent(activeProject.id)}/export`;
  };

  const handleImportZip = async (file: File) => {
    const form = new FormData();
    form.append('archive', file);
    const res = await fetch('/api/projects/import-zip', {
      method: 'POST',
      body: form,
    });
    if (res.ok) {
      const {project} = (await res.json()) as {project: ProjectDetail};
      await refreshProjectsList();
      await loadProject(project.id);
    }
  };

  const isRendering = Boolean(
    renderJob &&
      (renderJob.phase === 'validating' ||
        renderJob.phase === 'preparing' ||
        renderJob.phase === 'bundling' ||
        renderJob.phase === 'selecting' ||
        renderJob.phase === 'rendering' ||
        renderJob.phase === 'encoding')
  );

  if (isLoading) {
    return (
      <div className="h-screen w-screen bg-[#0B0E14] text-slate-300 flex items-center justify-center text-sm">
        جارٍ تحميل استوديو MotionForge AI...
      </div>
    );
  }

  return (
    <div className="h-screen w-screen flex flex-col bg-[#0B0E14] text-slate-100 overflow-hidden">
      <TopBar
        projectName={activeProject?.name || 'MotionForge AI'}
        isDirty={isDirty}
        isSaving={isSaving}
        isRendering={isRendering}
        onOpenTsxFile={handleOpenTsxFile}
        onSaveProject={handleSaveProject}
        onExportProject={handleExportProject}
        onImportZip={handleImportZip}
        onStartRender={handleStartRender}
        onCancelRender={handleCancelRender}
      />

      {/* Main 3-Column Studio Workspace */}
      <main className="flex-1 flex min-h-0 overflow-hidden">
        <ProjectSidebar
          projects={projects}
          activeProject={activeProject}
          templates={templates}
          onSelectProject={(id) => void loadProject(id)}
          onCreateProject={handleCreateProject}
          onDuplicateProject={handleDuplicateProject}
          onDeleteProject={handleDeleteProject}
          onUploadAssets={handleUploadAssets}
          onDeleteAsset={handleDeleteAsset}
          onInsertStaticFile={(fileName) => {
            editorHandleRef.current?.insertSnippet(`staticFile('${fileName}')`);
          }}
          onPlayRender={(rec) => {
            setActiveMp4(rec);
            setViewMode('mp4');
          }}
        />

        <CodeEditorPane
          ref={editorHandleRef}
          code={code}
          onChange={(val) => {
            setCode(val);
            setIsDirty(true);
          }}
          detectedConfig={detectedConfig}
          activeError={renderJob?.phase === 'error' && renderJob.error ? renderJob.error : previewError}
          isCompilingPreview={isCompilingPreview}
          onRefreshPreview={() => {
            if (activeProject) void compilePreview(activeProject.id, code);
          }}
          onUploadTsx={handleOpenTsxFile}
        />

        <PreviewAndSettingsPane
          projectId={activeProject?.id || ''}
          LiveComponent={LiveComponent}
          compileKey={compileKey}
          detectedConfig={detectedConfig}
          settings={settings}
          onChangeSettings={(next) => void handleSettingsChange(next)}
          previewError={previewError}
          autoRefresh={autoRefresh}
          onToggleAutoRefresh={setAutoRefresh}
          activeMp4={activeMp4}
          viewMode={viewMode}
          onChangeViewMode={setViewMode}
          onRuntimePreviewError={(err) =>
            setPreviewError({
              code: 'RENDER_FAILED',
              titleAr: 'خطأ في تشغيل المكون (Runtime Error)',
              messageAr: err.message,
              suggestionAr: 'تحقق من المتغيرات والأنماط داخل دالة المكون.',
              rawError: err.stack,
            })
          }
        />
      </main>

      <RenderStatusBar
        job={renderJob}
        previewError={previewError}
        onJumpToLine={(line) => editorHandleRef.current?.focusLine(line)}
        onRetryRender={() => void handleStartRender()}
        onViewMp4={() => setViewMode('mp4')}
      />
    </div>
  );
}
