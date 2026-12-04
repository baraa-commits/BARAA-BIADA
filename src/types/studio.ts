export type ResolutionPreset = 'code' | '1920x1080' | '1080x1920' | '1080x1080';
export type VideoQualityPreset = 'high' | 'balanced' | 'fast';
export type PreviewQuality = 1 | 0.75 | 0.5;

export interface CompositionConfig {
  id: string;
  width: number;
  height: number;
  fps: number;
  durationInFrames: number;
  durationInSeconds: number;
  source: 'compositionConfig' | 'CompositionTag' | 'inferred';
  hasRegisterRoot?: boolean;
  exportType?: 'default' | 'named' | 'registerRoot';
  componentName?: string;
}

export interface VideoSettings {
  resolutionMode: ResolutionPreset;
  width: number;
  height: number;
  fpsMode: 'code' | 'custom';
  fps: 24 | 30 | 60 | number;
  durationMode: 'code' | 'custom';
  durationInSeconds: number;
  quality: VideoQualityPreset;
  outputFormat: 'mp4';
  rangeMode: 'full' | 'partial';
  startFrame: number;
  endFrame: number;
}

export interface ProjectAsset {
  name: string;
  size: number;
  mimeType: string;
  kind: 'image' | 'audio' | 'video' | 'font' | 'other';
  url: string;
  updatedAt: string;
}

export interface RenderRecord {
  id: string;
  fileName: string;
  url: string;
  downloadUrl: string;
  size: number;
  width: number;
  height: number;
  fps: number;
  durationInFrames: number;
  durationInSeconds: number;
  createdAt: string;
  renderTimeMs: number;
}

export interface ProjectSummary {
  id: string;
  name: string;
  description: string;
  createdAt: string;
  updatedAt: string;
  settings: VideoSettings;
  lastRender?: RenderRecord | null;
  assetCount: number;
}

export interface ProjectDetail extends ProjectSummary {
  code: string;
  assets: ProjectAsset[];
  renders: RenderRecord[];
}

export type RenderErrorCode =
  | 'MISSING_ASSET'
  | 'MODULE_NOT_FOUND'
  | 'INVALID_TSX'
  | 'MISSING_COMPOSITION'
  | 'INVALID_DURATION'
  | 'BUNDLE_FAILED'
  | 'RENDER_FAILED'
  | 'BROWSER_ENV_ERROR'
  | 'CANCELLED';

export interface StructuredRenderError {
  code: RenderErrorCode;
  titleAr: string;
  messageAr: string;
  suggestionAr: string;
  line?: number;
  column?: number;
  rawError?: string;
  missingItem?: string;
}

export type RenderPhase =
  | 'idle'
  | 'validating'
  | 'preparing'
  | 'bundling'
  | 'selecting'
  | 'rendering'
  | 'encoding'
  | 'complete'
  | 'error'
  | 'cancelled';

export interface RenderJobStatus {
  jobId: string;
  projectId: string;
  phase: RenderPhase;
  phaseLabelAr: string;
  progress: number; // 0 to 100
  renderedFrames?: number;
  totalFrames?: number;
  encodedFrames?: number;
  logs: string[];
  error?: StructuredRenderError | null;
  result?: RenderRecord | null;
  startedAt: string;
  finishedAt?: string;
}

export interface CompilePreviewResponse {
  ok: boolean;
  bundledCode?: string;
  config?: CompositionConfig;
  warnings?: string[];
  error?: StructuredRenderError;
}
