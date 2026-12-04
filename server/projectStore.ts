import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import JSZip from 'jszip';
import type {
  ProjectAsset,
  ProjectDetail,
  ProjectSummary,
  RenderRecord,
  VideoSettings,
} from '../src/types/studio';
import {
  PROJECTS_DIR,
  RENDERS_DIR,
  assertSafeFileName,
  assertSafeId,
  ensureWorkspaceDirs,
  safeResolveInside,
} from './paths';
import {STARTER_TEMPLATES} from './templates';

interface StoredProjectJson {
  id: string;
  name: string;
  description: string;
  createdAt: string;
  updatedAt: string;
  settings: VideoSettings;
  lastRender?: RenderRecord | null;
}

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.avif']);
const AUDIO_EXTS = new Set(['.mp3', '.wav', '.aac', '.m4a', '.ogg', '.flac']);
const VIDEO_EXTS = new Set(['.mp4', '.webm', '.mov', '.mkv']);
const FONT_EXTS = new Set(['.ttf', '.otf', '.woff', '.woff2']);

function detectAssetKind(fileName: string): ProjectAsset['kind'] {
  const ext = path.extname(fileName).toLowerCase();
  if (IMAGE_EXTS.has(ext)) return 'image';
  if (AUDIO_EXTS.has(ext)) return 'audio';
  if (VIDEO_EXTS.has(ext)) return 'video';
  if (FONT_EXTS.has(ext)) return 'font';
  return 'other';
}

function guessMime(fileName: string): string {
  const ext = path.extname(fileName).toLowerCase();
  const map: Record<string, string> = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
    '.mp3': 'audio/mpeg',
    '.wav': 'audio/wav',
    '.ogg': 'audio/ogg',
    '.m4a': 'audio/mp4',
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
    '.ttf': 'font/ttf',
    '.otf': 'font/otf',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
  };
  return map[ext] || 'application/octet-stream';
}

export function getProjectDir(projectId: string): string {
  const id = assertSafeId(projectId, 'projectId');
  return safeResolveInside(PROJECTS_DIR, id);
}

export function getProjectPublicDir(projectId: string): string {
  return safeResolveInside(getProjectDir(projectId), 'public');
}

export function getProjectRendersDir(projectId: string): string {
  const id = assertSafeId(projectId, 'projectId');
  return safeResolveInside(RENDERS_DIR, id);
}

export function seedInitialProjectIfEmpty(): void {
  ensureWorkspaceDirs();
  const existing = fs.readdirSync(PROJECTS_DIR).filter((entry) => {
    const p = path.join(PROJECTS_DIR, entry);
    return fs.statSync(p).isDirectory();
  });

  if (existing.length === 0) {
    const starter = STARTER_TEMPLATES[0];
    createProject({
      id: 'default-launch',
      name: starter.name,
      description: starter.description,
      code: starter.code,
      settings: starter.settings,
    });
  }
}

export function listProjects(): ProjectSummary[] {
  ensureWorkspaceDirs();
  const dirs = fs.readdirSync(PROJECTS_DIR);
  const items: ProjectSummary[] = [];

  for (const dirName of dirs) {
    const dirPath = path.join(PROJECTS_DIR, dirName);
    if (!fs.statSync(dirPath).isDirectory()) continue;
    const metaPath = path.join(dirPath, 'project.json');
    if (!fs.existsSync(metaPath)) continue;

    try {
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as StoredProjectJson;
      const publicDir = path.join(dirPath, 'public');
      const assetCount = fs.existsSync(publicDir)
        ? fs.readdirSync(publicDir).filter((f) => !f.startsWith('.')).length
        : 0;
      const renders = listRenders(meta.id);
      items.push({
        ...meta,
        lastRender: renders[0] ?? meta.lastRender ?? null,
        assetCount,
      });
    } catch {
      // skip corrupt project metadata
    }
  }

  return items.sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  );
}

export function getProject(projectId: string): ProjectDetail | null {
  ensureWorkspaceDirs();
  const dir = getProjectDir(projectId);
  const metaPath = safeResolveInside(dir, 'project.json');
  const codePath = safeResolveInside(dir, 'composition.tsx');

  if (!fs.existsSync(metaPath)) {
    return null;
  }

  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as StoredProjectJson;
  const code = fs.existsSync(codePath) ? fs.readFileSync(codePath, 'utf8') : '';
  const assets = listAssets(projectId);
  const renders = listRenders(projectId);

  return {
    ...meta,
    code,
    assets,
    renders,
    lastRender: renders[0] ?? meta.lastRender ?? null,
    assetCount: assets.length,
  };
}

export function createProject(params: {
  id?: string;
  name?: string;
  description?: string;
  templateId?: string;
  code?: string;
  settings?: VideoSettings;
}): ProjectDetail {
  ensureWorkspaceDirs();

  const template =
    STARTER_TEMPLATES.find((t) => t.id === params.templateId) || STARTER_TEMPLATES[0];

  const id = params.id
    ? assertSafeId(params.id, 'projectId')
    : `proj-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`;

  const dir = getProjectDir(id);
  const publicDir = getProjectPublicDir(id);
  const rendersDir = getProjectRendersDir(id);

  fs.mkdirSync(dir, {recursive: true});
  fs.mkdirSync(publicDir, {recursive: true});
  fs.mkdirSync(rendersDir, {recursive: true});

  const now = new Date().toISOString();
  const meta: StoredProjectJson = {
    id,
    name: (params.name || template.name || 'مشروع جديد').trim(),
    description: (params.description || template.description || '').trim(),
    createdAt: now,
    updatedAt: now,
    settings: params.settings || {...template.settings},
    lastRender: null,
  };

  fs.writeFileSync(safeResolveInside(dir, 'project.json'), JSON.stringify(meta, null, 2), 'utf8');
  fs.writeFileSync(
    safeResolveInside(dir, 'composition.tsx'),
    params.code ?? template.code,
    'utf8'
  );

  return getProject(id)!;
}

export function saveProject(
  projectId: string,
  updates: {
    name?: string;
    description?: string;
    code?: string;
    settings?: VideoSettings;
    lastRender?: RenderRecord | null;
  }
): ProjectDetail | null {
  const dir = getProjectDir(projectId);
  const metaPath = safeResolveInside(dir, 'project.json');
  if (!fs.existsSync(metaPath)) return null;

  const current = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as StoredProjectJson;
  const next: StoredProjectJson = {
    ...current,
    name: updates.name !== undefined ? updates.name.trim() || current.name : current.name,
    description: updates.description !== undefined ? updates.description : current.description,
    settings: updates.settings !== undefined ? updates.settings : current.settings,
    lastRender: updates.lastRender !== undefined ? updates.lastRender : current.lastRender,
    updatedAt: new Date().toISOString(),
  };

  fs.writeFileSync(metaPath, JSON.stringify(next, null, 2), 'utf8');
  if (updates.code !== undefined) {
    fs.writeFileSync(safeResolveInside(dir, 'composition.tsx'), updates.code, 'utf8');
  }

  return getProject(projectId);
}

export function duplicateProject(projectId: string, newName?: string): ProjectDetail | null {
  const existing = getProject(projectId);
  if (!existing) return null;

  const created = createProject({
    name: newName?.trim() || `${existing.name} (نسخة)`,
    description: existing.description,
    code: existing.code,
    settings: {...existing.settings},
  });

  const srcPublic = getProjectPublicDir(projectId);
  const dstPublic = getProjectPublicDir(created.id);
  if (fs.existsSync(srcPublic)) {
    fs.cpSync(srcPublic, dstPublic, {recursive: true, force: true});
  }

  return getProject(created.id);
}

export function deleteProject(projectId: string): boolean {
  const dir = getProjectDir(projectId);
  const rendersDir = getProjectRendersDir(projectId);
  let deleted = false;

  if (fs.existsSync(dir)) {
    fs.rmSync(dir, {recursive: true, force: true});
    deleted = true;
  }
  if (fs.existsSync(rendersDir)) {
    fs.rmSync(rendersDir, {recursive: true, force: true});
  }
  return deleted;
}

export function listAssets(projectId: string): ProjectAsset[] {
  const publicDir = getProjectPublicDir(projectId);
  if (!fs.existsSync(publicDir)) return [];

  const entries = fs.readdirSync(publicDir);
  const assets: ProjectAsset[] = [];

  for (const entry of entries) {
    if (entry.startsWith('.')) continue;
    const fullPath = safeResolveInside(publicDir, entry);
    const stat = fs.statSync(fullPath);
    if (!stat.isFile()) continue;

    assets.push({
      name: entry,
      size: stat.size,
      mimeType: guessMime(entry),
      kind: detectAssetKind(entry),
      url: `/api/projects/${encodeURIComponent(projectId)}/assets/${encodeURIComponent(entry)}`,
      updatedAt: stat.mtime.toISOString(),
    });
  }

  return assets.sort((a, b) => a.name.localeCompare(b.name));
}

export function deleteAsset(projectId: string, fileName: string): boolean {
  const safeName = assertSafeFileName(fileName);
  const target = safeResolveInside(getProjectPublicDir(projectId), safeName);
  if (fs.existsSync(target) && fs.statSync(target).isFile()) {
    fs.unlinkSync(target);
    return true;
  }
  return false;
}

export function listRenders(projectId: string): RenderRecord[] {
  const rendersDir = getProjectRendersDir(projectId);
  if (!fs.existsSync(rendersDir)) return [];

  const entries = fs.readdirSync(rendersDir);
  const records: RenderRecord[] = [];

  for (const entry of entries) {
    if (!entry.endsWith('.json')) continue;
    try {
      const metaPath = safeResolveInside(rendersDir, entry);
      const record = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as RenderRecord;
      const mp4Path = safeResolveInside(rendersDir, record.fileName);
      if (fs.existsSync(mp4Path)) {
        records.push(record);
      }
    } catch {
      // skip invalid metadata
    }
  }

  return records.sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

export function saveRenderRecord(projectId: string, record: RenderRecord): void {
  const rendersDir = getProjectRendersDir(projectId);
  fs.mkdirSync(rendersDir, {recursive: true});
  const metaFile = safeResolveInside(rendersDir, `${record.id}.json`);
  fs.writeFileSync(metaFile, JSON.stringify(record, null, 2), 'utf8');
  saveProject(projectId, {lastRender: record});
}

export async function exportProjectZip(projectId: string): Promise<{buffer: Buffer; fileName: string} | null> {
  const project = getProject(projectId);
  if (!project) return null;

  const zip = new JSZip();
  zip.file(
    'project.json',
    JSON.stringify(
      {
        name: project.name,
        description: project.description,
        settings: project.settings,
      },
      null,
      2
    )
  );
  zip.file('composition.tsx', project.code);

  const publicDir = getProjectPublicDir(projectId);
  if (fs.existsSync(publicDir)) {
    const publicFolder = zip.folder('public');
    for (const file of fs.readdirSync(publicDir)) {
      if (file.startsWith('.')) continue;
      const fullPath = safeResolveInside(publicDir, file);
      if (fs.statSync(fullPath).isFile()) {
        publicFolder?.file(file, fs.readFileSync(fullPath));
      }
    }
  }

  const buffer = await zip.generateAsync({type: 'nodebuffer', compression: 'DEFLATE'});
  const slug = project.name.replace(/[^\w\u0600-\u06FF-]+/g, '-').replace(/^-+|-+$/g, '') || project.id;
  return {
    buffer,
    fileName: `${slug}.motionforge.zip`,
  };
}

export async function importProjectZip(buffer: Buffer): Promise<ProjectDetail> {
  const zip = await JSZip.loadAsync(buffer);
  let name = 'مشروع مستورد';
  let description = '';
  let settings: VideoSettings | undefined;
  let code = '';

  const projectJsonFile = zip.file('project.json');
  if (projectJsonFile) {
    try {
      const parsed = JSON.parse(await projectJsonFile.async('string'));
      if (parsed.name) name = String(parsed.name);
      if (parsed.description) description = String(parsed.description);
      if (parsed.settings) settings = parsed.settings as VideoSettings;
    } catch {
      // ignore invalid metadata
    }
  }

  const tsxEntry =
    zip.file('composition.tsx') ||
    Object.values(zip.files).find((f) => !f.dir && f.name.endsWith('.tsx'));

  if (!tsxEntry) {
    throw new Error('لم يتم العثور على ملف TSX داخل الحزمة المستوردة.');
  }

  code = await tsxEntry.async('string');

  const created = createProject({
    name,
    description,
    code,
    settings,
  });

  const publicDir = getProjectPublicDir(created.id);
  for (const [entryPath, fileObj] of Object.entries(zip.files)) {
    if (fileObj.dir) continue;
    if (entryPath.startsWith('public/')) {
      const fileName = assertSafeFileName(entryPath.slice('public/'.length));
      if (!fileName || fileName.startsWith('.')) continue;
      const target = safeResolveInside(publicDir, fileName);
      const data = await fileObj.async('nodebuffer');
      fs.writeFileSync(target, data);
    }
  }

  return getProject(created.id)!;
}
