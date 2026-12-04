import React, {useEffect, useImperativeHandle, useRef} from 'react';
import Editor, {loader, type OnMount} from '@monaco-editor/react';
import * as monaco from 'monaco-editor';
import editorWorker from 'monaco-editor/editor/editor.worker.js?worker';
import tsWorker from 'monaco-editor/language/typescript/ts.worker.js?worker';
import {CheckCircle2, FileCode2, RefreshCw, Sparkles, Upload} from 'lucide-react';
import type {CompositionConfig, StructuredRenderError} from '../types/studio';

// Configure local Monaco workers (no external CDN dependency)
const globalWithMonaco = self as unknown as {
  MonacoEnvironment?: {
    getWorker: (_moduleId: string, label: string) => Worker;
  };
};

function createSafeWorker(factory: () => Worker): Worker {
  const worker = factory();
  // Prevent transient cross-origin/proxy worker load Event from bubbling as an uncaught window error
  worker.addEventListener('error', (event) => {
    event.preventDefault();
  });
  Object.defineProperty(worker, 'onerror', {
    configurable: true,
    set() {
      // suppress Monaco SimpleWorker throwing raw Event objects
    },
    get() {
      return null;
    },
  });
  return worker;
}

if (!globalWithMonaco.MonacoEnvironment) {
  globalWithMonaco.MonacoEnvironment = {
    getWorker(_moduleId: string, label: string) {
      if (label === 'typescript' || label === 'javascript') {
        return createSafeWorker(() => new tsWorker());
      }
      return createSafeWorker(() => new editorWorker());
    },
  };
}

loader.config({monaco});

let extraLibsConfigured = false;
function configureMonacoTypeScript() {
  if (extraLibsConfigured) return;
  extraLibsConfigured = true;

  monaco.typescript.typescriptDefaults.setCompilerOptions({
    target: monaco.typescript.ScriptTarget.ES2020,
    allowNonTsExtensions: true,
    moduleResolution: monaco.typescript.ModuleResolutionKind.NodeJs,
    module: monaco.typescript.ModuleKind.ESNext,
    noEmit: true,
    esModuleInterop: true,
    jsx: monaco.typescript.JsxEmit.ReactJSX,
    reactNamespace: 'React',
    allowJs: true,
    strict: false,
    skipLibCheck: true,
  });

  monaco.typescript.typescriptDefaults.setDiagnosticsOptions({
    noSemanticValidation: false,
    noSyntaxValidation: false,
  });

  // Minimal ambient types for React & Remotion so pasted TSX gets rich IntelliSense without noise
  monaco.typescript.typescriptDefaults.addExtraLib(
    `
    declare module 'react' {
      export type FC<P = {}> = (props: P & { children?: any }) => any;
      export type ReactNode = any;
      export type CSSProperties = Record<string, string | number | undefined>;
      export function useState<T>(initial: T | (() => T)): [T, (next: T | ((prev: T) => T)) => void];
      export function useEffect(fn: () => void | (() => void), deps?: any[]): void;
      export function useMemo<T>(fn: () => T, deps?: any[]): T;
      export function useRef<T>(initial: T): { current: T };
      const React: any;
      export default React;
    }
    declare module 'remotion' {
      export function useCurrentFrame(): number;
      export function useVideoConfig(): {
        width: number;
        height: number;
        fps: number;
        durationInFrames: number;
        id: string;
        defaultProps?: Record<string, unknown>;
      };
      export function interpolate(
        input: number,
        inputRange: readonly number[],
        outputRange: readonly number[],
        options?: {
          extrapolateLeft?: 'extend' | 'clamp' | 'wrap' | 'identity';
          extrapolateRight?: 'extend' | 'clamp' | 'wrap' | 'identity';
          easing?: (t: number) => number;
        }
      ): number;
      export function spring(options: {
        frame: number;
        fps: number;
        from?: number;
        to?: number;
        delay?: number;
        durationInFrames?: number;
        config?: {
          damping?: number;
          mass?: number;
          stiffness?: number;
          overshootClamping?: boolean;
        };
      }): number;
      export const Easing: Record<string, any>;
      export function random(seed: string | number): number;
      export function staticFile(path: string): string;
      export function registerRoot(component: any): void;
      export const AbsoluteFill: any;
      export const Sequence: any;
      export const Series: any;
      export const Loop: any;
      export const Img: any;
      export const Audio: any;
      export const Video: any;
      export const OffthreadVideo: any;
      export const Composition: any;
    }
    declare module '@remotion/shapes' {
      export const Circle: any;
      export const Rect: any;
      export const Triangle: any;
      export const Star: any;
      export const Polygon: any;
      export const Ellipse: any;
      export const Pie: any;
    }
    declare module '@remotion/transitions' {
      export const TransitionSeries: any;
      export function linearTiming(opts: { durationInFrames: number }): any;
      export function springTiming(opts?: any): any;
    }
    declare module 'lucide-react' {
      const Icons: Record<string, any>;
      export = Icons;
    }
    `,
    'file:///node_modules/@types/remotion-studio/index.d.ts'
  );
}

export interface CodeEditorHandle {
  focusLine: (line: number) => void;
  insertSnippet: (snippet: string) => void;
  formatDocument: () => void;
}

interface CodeEditorPaneProps {
  code: string;
  onChange: (value: string) => void;
  detectedConfig: CompositionConfig | null;
  activeError: StructuredRenderError | null;
  isCompilingPreview: boolean;
  onRefreshPreview: () => void;
  onUploadTsx: (file: File) => void;
}

export const CodeEditorPane = React.forwardRef<CodeEditorHandle, CodeEditorPaneProps>(
  (
    {
      code,
      onChange,
      detectedConfig,
      activeError,
      isCompilingPreview,
      onRefreshPreview,
      onUploadTsx,
    },
    ref
  ) => {
    const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
    const decorationsRef = useRef<string[]>([]);
    const uploadRef = useRef<HTMLInputElement>(null);

    const handleMount: OnMount = (editor) => {
      editorRef.current = editor;
      configureMonacoTypeScript();

      monaco.editor.defineTheme('motionforge-dark', {
        base: 'vs-dark',
        inherit: true,
        rules: [
          {token: 'comment', foreground: '64748B', fontStyle: 'italic'},
          {token: 'keyword', foreground: '818CF8'},
          {token: 'string', foreground: '34D399'},
          {token: 'number', foreground: 'FBBF24'},
          {token: 'type', foreground: '38BDF8'},
        ],
        colors: {
          'editor.background': '#0B0E14',
          'editor.foreground': '#E2E8F0',
          'editorLineNumber.foreground': '#475569',
          'editorLineNumber.activeForeground': '#94A3B8',
          'editor.lineHighlightBackground': '#131926',
          'editor.selectionBackground': '#6366F133',
          'editorCursor.foreground': '#818CF8',
        },
      });
      monaco.editor.setTheme('motionforge-dark');
    };

    useImperativeHandle(ref, () => ({
      focusLine(line: number) {
        const editor = editorRef.current;
        if (!editor || !line) return;
        editor.revealLineInCenter(line);
        editor.setPosition({lineNumber: line, column: 1});
        editor.focus();
      },
      insertSnippet(snippet: string) {
        const editor = editorRef.current;
        if (!editor) return;
        const selection = editor.getSelection();
        if (selection) {
          editor.executeEdits('insert-asset', [
            {
              range: selection,
              text: snippet,
              forceMoveMarkers: true,
            },
          ]);
          editor.focus();
        }
      },
      formatDocument() {
        editorRef.current?.getAction('editor.action.formatDocument')?.run();
      },
    }));

    // Highlight error line in Monaco when an error with line number exists
    useEffect(() => {
      const editor = editorRef.current;
      if (!editor) return;
      const model = editor.getModel();
      if (!model) return;

      if (activeError?.line && activeError.line > 0 && activeError.line <= model.getLineCount()) {
        decorationsRef.current = editor.deltaDecorations(decorationsRef.current, [
          {
            range: new monaco.Range(activeError.line, 1, activeError.line, 1),
            options: {
              isWholeLine: true,
              className: 'bg-red-500/15',
              glyphMarginClassName: 'bg-red-500',
            },
          },
        ]);
      } else {
        decorationsRef.current = editor.deltaDecorations(decorationsRef.current, []);
      }
    }, [activeError]);

    return (
      <section className="flex-1 min-w-0 flex flex-col bg-[#0B0E14] min-h-0">
        {/* Editor Toolbar */}
        <div className="h-11 shrink-0 px-4 border-b border-slate-800/80 bg-[#10141E] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-200 whitespace-nowrap shrink-0">
              <FileCode2 className="w-4 h-4 text-indigo-400" />
              <span className="font-mono">composition.tsx</span>
            </div>

            {detectedConfig && !activeError && (
              <div className="hidden lg:flex items-center gap-1.5 text-[11px] text-slate-400 tabular-nums truncate">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                <span className="text-slate-300 font-mono">{detectedConfig.id}</span>
                <span aria-hidden="true">·</span>
                <span>
                  {detectedConfig.width}×{detectedConfig.height}
                </span>
                <span aria-hidden="true">·</span>
                <span>{detectedConfig.fps}fps</span>
                <span aria-hidden="true">·</span>
                <span>{detectedConfig.durationInSeconds}ث</span>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => uploadRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:text-white hover:bg-slate-800 rounded transition-colors whitespace-nowrap cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>استيراد TSX</span>
            </button>
            <input
              ref={uploadRef}
              type="file"
              accept=".tsx,.ts,.jsx,.js"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onUploadTsx(file);
                e.target.value = '';
              }}
            />

            <button
              type="button"
              onClick={() => editorRef.current?.getAction('editor.action.formatDocument')?.run()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:text-white hover:bg-slate-800 rounded transition-colors whitespace-nowrap cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>تنسيق</span>
            </button>

            <button
              type="button"
              onClick={onRefreshPreview}
              disabled={isCompilingPreview}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-indigo-300 hover:text-white bg-indigo-600/15 hover:bg-indigo-600/30 rounded transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isCompilingPreview ? 'animate-spin' : ''}`} />
              <span>تحديث المعاينة</span>
            </button>
          </div>
        </div>

        {/* Monaco TSX Editor (Force LTR for code correctness) */}
        <div className="flex-1 min-h-0" dir="ltr">
          <Editor
            height="100%"
            path="file:///composition.tsx"
            defaultLanguage="typescript"
            language="typescript"
            value={code}
            onChange={(val) => onChange(val ?? '')}
            onMount={handleMount}
            options={{
              fontSize: 13.5,
              lineHeight: 22,
              fontFamily: "'JetBrains Mono', ui-monospace, SFMono-Regular, monospace",
              minimap: {enabled: false},
              scrollBeyondLastLine: false,
              automaticLayout: true,
              tabSize: 2,
              wordWrap: 'on',
              padding: {top: 14, bottom: 14},
              smoothScrolling: true,
              cursorBlinking: 'smooth',
              renderLineHighlight: 'line',
              glyphMargin: false,
              folding: true,
            }}
          />
        </div>
      </section>
    );
  }
);

CodeEditorPane.displayName = 'CodeEditorPane';
