import React, {useRef} from 'react';
import {Download, FileCode2, FolderUp, Play, Save, Square} from 'lucide-react';

interface TopBarProps {
  projectName: string;
  isDirty: boolean;
  isSaving: boolean;
  isRendering: boolean;
  onOpenTsxFile: (file: File) => void;
  onSaveProject: () => void;
  onExportProject: () => void;
  onImportZip: (file: File) => void;
  onStartRender: () => void;
  onCancelRender: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  projectName,
  isDirty,
  isSaving,
  isRendering,
  onOpenTsxFile,
  onSaveProject,
  onExportProject,
  onImportZip,
  onStartRender,
  onCancelRender,
}) => {
  const tsxInputRef = useRef<HTMLInputElement>(null);
  const zipInputRef = useRef<HTMLInputElement>(null);

  return (
    <header className="h-14 shrink-0 border-b border-slate-800/80 bg-[#0F131C] px-5 flex items-center justify-between gap-8">
      {/* Zone 1: Single-element Brand Wordmark */}
      <a
        href="/"
        onClick={(e) => e.preventDefault()}
        className="text-lg font-bold tracking-tight text-slate-100 whitespace-nowrap shrink-0"
        style={{fontFamily: "'Plus Jakarta Sans', var(--font-sans)"}}
      >
        MotionForge AI
      </a>

      {/* Zone 2: Concise single-line workspace actions */}
      <nav className="hidden md:flex items-center gap-6 text-xs font-medium text-slate-300">
        <span className="text-slate-400 truncate max-w-[200px]" title={projectName}>
          {projectName}
          {isDirty ? ' *' : ''}
        </span>

        <button
          type="button"
          onClick={() => tsxInputRef.current?.click()}
          className="inline-flex items-center gap-1.5 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <FileCode2 className="w-3.5 h-3.5 text-slate-400" />
          <span>فتح ملف TSX</span>
        </button>

        <button
          type="button"
          onClick={onSaveProject}
          disabled={isSaving}
          className="inline-flex items-center gap-1.5 hover:text-white transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
        >
          <Save className="w-3.5 h-3.5 text-slate-400" />
          <span>{isSaving ? 'جارٍ الحفظ...' : 'حفظ المشروع'}</span>
        </button>

        <button
          type="button"
          onClick={onExportProject}
          className="inline-flex items-center gap-1.5 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5 text-slate-400" />
          <span>تصدير الحزمة</span>
        </button>

        <button
          type="button"
          onClick={() => zipInputRef.current?.click()}
          className="inline-flex items-center gap-1.5 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <FolderUp className="w-3.5 h-3.5 text-slate-400" />
          <span>استيراد حزمة</span>
        </button>
      </nav>

      {/* Hidden File Inputs */}
      <input
        ref={tsxInputRef}
        type="file"
        accept=".tsx,.ts,.jsx,.js"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onOpenTsxFile(f);
          e.target.value = '';
        }}
      />
      <input
        ref={zipInputRef}
        type="file"
        accept=".zip"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onImportZip(f);
          e.target.value = '';
        }}
      />

      {/* Zone 3: Single Primary Action */}
      <div className="flex items-center shrink-0">
        {isRendering ? (
          <button
            type="button"
            onClick={onCancelRender}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Square className="w-3.5 h-3.5 fill-current" />
            <span>إلغاء الرندر</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onStartRender}
            title="Ctrl + Enter"
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>توليد الفيديو MP4</span>
          </button>
        )}
      </div>
    </header>
  );
};
