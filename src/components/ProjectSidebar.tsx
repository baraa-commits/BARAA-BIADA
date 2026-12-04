import React, {useMemo, useRef, useState} from 'react';
import {
  Copy,
  Download,
  FileAudio,
  FileImage,
  FileType,
  FileVideo,
  FolderPlus,
  Play,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  ProjectAsset,
  ProjectDetail,
  ProjectSummary,
  RenderRecord,
} from '../types/studio';
import type {StarterTemplate} from '../../server/templates';

interface ProjectSidebarProps {
  projects: ProjectSummary[];
  activeProject: ProjectDetail | null;
  templates: StarterTemplate[];
  onSelectProject: (projectId: string) => void;
  onCreateProject: (params: {name: string; templateId: string}) => Promise<void>;
  onDuplicateProject: (projectId: string) => Promise<void>;
  onDeleteProject: (projectId: string) => Promise<void>;
  onUploadAssets: (files: FileList) => Promise<void>;
  onDeleteAsset: (fileName: string) => Promise<void>;
  onInsertStaticFile: (fileName: string) => void;
  onPlayRender: (render: RenderRecord) => void;
}

type SidebarTab = 'projects' | 'assets' | 'renders';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function assetIcon(kind: ProjectAsset['kind']) {
  if (kind === 'image') return <FileImage className="w-4 h-4 text-sky-400 shrink-0" />;
  if (kind === 'audio') return <FileAudio className="w-4 h-4 text-emerald-400 shrink-0" />;
  if (kind === 'video') return <FileVideo className="w-4 h-4 text-indigo-400 shrink-0" />;
  return <FileType className="w-4 h-4 text-slate-400 shrink-0" />;
}

export const ProjectSidebar: React.FC<ProjectSidebarProps> = ({
  projects,
  activeProject,
  templates,
  onSelectProject,
  onCreateProject,
  onDuplicateProject,
  onDeleteProject,
  onUploadAssets,
  onDeleteAsset,
  onInsertStaticFile,
  onPlayRender,
}) => {
  const [tab, setTab] = useState<SidebarTab>('projects');
  const [searchQuery, setSearchQuery] = useState('');
  const [showNewForm, setShowNewForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newTemplateId, setNewTemplateId] = useState('kinetic-launch');
  const [creating, setCreating] = useState(false);
  const [uploading, setUploading] = useState(false);
  const assetInputRef = useRef<HTMLInputElement>(null);

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q)
    );
  }, [projects, searchQuery]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || creating) return;
    setCreating(true);
    try {
      await onCreateProject({name: newName.trim(), templateId: newTemplateId});
      setNewName('');
      setShowNewForm(false);
    } finally {
      setCreating(false);
    }
  };

  const handleUploadFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    try {
      await onUploadAssets(files);
    } finally {
      setUploading(false);
    }
  };

  return (
    <aside className="w-68 shrink-0 border-l border-slate-800/80 bg-[#0F131C] flex flex-col min-h-0">
      {/* Segmented Navigation Tabs */}
      <div className="p-2.5 border-b border-slate-800/80">
        <div className="grid grid-cols-3 gap-1 p-1 bg-[#0B0E14] rounded-lg">
          <button
            type="button"
            onClick={() => setTab('projects')}
            className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              tab === 'projects'
                ? 'bg-slate-800 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            المشاريع
          </button>
          <button
            type="button"
            onClick={() => setTab('assets')}
            className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              tab === 'assets'
                ? 'bg-slate-800 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            الأصول ({activeProject?.assets.length ?? 0})
          </button>
          <button
            type="button"
            onClick={() => setTab('renders')}
            className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              tab === 'renders'
                ? 'bg-slate-800 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            المخرجات ({activeProject?.renders.length ?? 0})
          </button>
        </div>
      </div>

      {/* Tab 1: Projects */}
      {tab === 'projects' && (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="p-3 space-y-2.5 border-b border-slate-800/60">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-300">قائمة المشاريع</span>
              <button
                type="button"
                onClick={() => setShowNewForm((prev) => !prev)}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-indigo-300 hover:text-white hover:bg-indigo-600/20 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FolderPlus className="w-3.5 h-3.5" />
                <span>مشروع جديد</span>
              </button>
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="ابحث في المشاريع..."
                className="w-full bg-[#0B0E14] border border-slate-800 rounded-md pr-8 pl-2.5 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
              />
            </div>

            {showNewForm && (
              <form onSubmit={handleCreate} className="pt-2 space-y-2 border-t border-slate-800/70">
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="اسم المشروع الجديد..."
                  className="w-full bg-[#0B0E14] border border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-indigo-500"
                  required
                />
                <select
                  value={newTemplateId}
                  onChange={(e) => setNewTemplateId(e.target.value)}
                  className="w-full bg-[#0B0E14] border border-slate-700 rounded-md px-2 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
                >
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
                <div className="flex items-center gap-2">
                  <button
                    type="submit"
                    disabled={creating}
                    className="flex-1 py-1.5 text-xs font-medium bg-indigo-600 hover:bg-indigo-500 text-white rounded-md transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {creating ? 'جارٍ الإنشاء...' : 'إنشاء'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowNewForm(false)}
                    className="px-3 py-1.5 text-xs text-slate-400 hover:text-slate-200 cursor-pointer"
                  >
                    إلغاء
                  </button>
                </div>
              </form>
            )}
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-800/50">
            {filteredProjects.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 space-y-2">
                <p>لا توجد مشاريع مطابقة.</p>
                <button
                  type="button"
                  onClick={() => setShowNewForm(true)}
                  className="text-indigo-400 hover:text-indigo-300 font-medium cursor-pointer"
                >
                  إنشاء مشروع جديد
                </button>
              </div>
            ) : (
              filteredProjects.map((proj) => {
                const isActive = proj.id === activeProject?.id;
                return (
                  <div
                    key={proj.id}
                    className={`group p-3 transition-colors ${
                      isActive ? 'bg-indigo-600/10' : 'hover:bg-slate-800/35'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectProject(proj.id)}
                        className="flex-1 text-right min-w-0 cursor-pointer"
                      >
                        <div
                          className={`text-xs font-semibold truncate ${
                            isActive ? 'text-indigo-300' : 'text-slate-200'
                          }`}
                        >
                          {proj.name}
                        </div>
                        <div className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-500 tabular-nums">
                          <span>
                            {proj.settings.width}×{proj.settings.height}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{proj.settings.fps}fps</span>
                          <span aria-hidden="true">·</span>
                          <span>{proj.assetCount} أصول</span>
                        </div>
                      </button>

                      <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                        <button
                          type="button"
                          onClick={() => onDuplicateProject(proj.id)}
                          title="نسخ المشروع"
                          className="p-1 text-slate-400 hover:text-white rounded cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        {projects.length > 1 && (
                          <button
                            type="button"
                            onClick={() => onDeleteProject(proj.id)}
                            title="حذف المشروع"
                            className="p-1 text-slate-400 hover:text-red-400 rounded cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Tab 2: Project Assets */}
      {tab === 'assets' && (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="p-3 border-b border-slate-800/60 space-y-2">
            <button
              type="button"
              onClick={() => assetInputRef.current?.click()}
              disabled={!activeProject || uploading}
              className="w-full flex items-center justify-center gap-2 py-2 px-3 bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-medium rounded-lg transition-colors cursor-pointer disabled:opacity-50"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{uploading ? 'جارٍ الرفع...' : 'رفع صور أو ملفات صوتية'}</span>
            </button>
            <input
              ref={assetInputRef}
              type="file"
              multiple
              accept="image/*,audio/*,video/*,.ttf,.otf,.woff,.woff2"
              className="hidden"
              onChange={(e) => {
                void handleUploadFiles(e.target.files);
                e.target.value = '';
              }}
            />
            <p className="text-[11px] text-slate-400 leading-relaxed">
              تُحفظ الملفات داخل مجلد <code className="text-indigo-300 font-mono">public/</code> الخاص بالمشروع وتُستدعى بـ{' '}
              <code className="text-indigo-300 font-mono">staticFile(&apos;name&apos;)</code>.
            </p>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-800/50">
            {!activeProject || activeProject.assets.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 space-y-2">
                <p>لا توجد صور أو ملفات صوتية مرفوعة لهذا المشروع بعد.</p>
                <button
                  type="button"
                  onClick={() => assetInputRef.current?.click()}
                  className="text-indigo-400 hover:text-indigo-300 font-medium cursor-pointer"
                >
                  رفع أول ملف
                </button>
              </div>
            ) : (
              activeProject.assets.map((asset) => (
                <div
                  key={asset.name}
                  className="p-3 flex items-center gap-2.5 hover:bg-slate-800/35 transition-colors"
                >
                  {asset.kind === 'image' ? (
                    <img
                      src={asset.url}
                      alt={asset.name}
                      referrerPolicy="no-referrer"
                      className="w-9 h-9 rounded object-cover bg-slate-900 border border-slate-800 shrink-0"
                    />
                  ) : (
                    <div className="w-9 h-9 rounded bg-slate-900 border border-slate-800 flex items-center justify-center shrink-0">
                      {assetIcon(asset.kind)}
                    </div>
                  )}

                  <div className="flex-1 min-w-0">
                    <div className="text-xs font-medium text-slate-200 truncate font-mono">
                      {asset.name}
                    </div>
                    <div className="text-[11px] text-slate-500 tabular-nums">
                      {formatBytes(asset.size)}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onInsertStaticFile(asset.name)}
                      title="إدراج staticFile في المحرر"
                      className="p-1.5 text-indigo-400 hover:text-indigo-300 hover:bg-indigo-500/10 rounded cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteAsset(asset.name)}
                      title="حذف الأصل"
                      className="p-1.5 text-slate-400 hover:text-red-400 hover:bg-red-500/10 rounded cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Tab 3: Rendered Outputs */}
      {tab === 'renders' && (
        <div className="flex-1 overflow-y-auto divide-y divide-slate-800/50">
          {!activeProject || activeProject.renders.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500 leading-relaxed">
              لم يتم تصدير أي فيديو MP4 لهذا المشروع بعد. اضغط على «توليد الفيديو MP4» لبدء الرندر الحقيقي.
            </div>
          ) : (
            activeProject.renders.map((rec) => (
              <div key={rec.id} className="p-3 space-y-2 hover:bg-slate-800/30 transition-colors">
                <div className="text-xs font-medium text-slate-200 truncate font-mono" dir="ltr">
                  {rec.fileName}
                </div>
                <div className="text-[11px] text-slate-400 tabular-nums flex items-center gap-1.5 flex-wrap">
                  <span>
                    {rec.width}×{rec.height}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{rec.fps}fps</span>
                  <span aria-hidden="true">·</span>
                  <span>{formatBytes(rec.size)}</span>
                  <span aria-hidden="true">·</span>
                  <span>{(rec.renderTimeMs / 1000).toFixed(1)}ث</span>
                </div>
                <div className="flex items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => onPlayRender(rec)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-slate-800 hover:bg-slate-700 text-slate-100 rounded transition-colors cursor-pointer"
                  >
                    <Play className="w-3 h-3" />
                    <span>تشغيل</span>
                  </button>
                  <a
                    href={rec.downloadUrl}
                    download={rec.fileName}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-indigo-600/20 hover:bg-indigo-600/35 text-indigo-300 rounded transition-colors"
                  >
                    <Download className="w-3 h-3" />
                    <span>تحميل MP4</span>
                  </a>
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </aside>
  );
};
