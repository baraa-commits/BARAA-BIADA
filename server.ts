import dotenv from 'dotenv';
dotenv.config();

import express from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import {
  ensureBrowserRuntimeReady,
  getCachedBrowserRuntime,
} from './server/browserRuntime';
import {
  assertSafeFileName,
  assertSafeId,
  ensureWorkspaceDirs,
  safeResolveInside,
} from './server/paths';
import {compileTsxForLivePreview} from './server/previewCompiler';
import {
  createProject,
  deleteAsset,
  deleteProject,
  duplicateProject,
  exportProjectZip,
  getProject,
  getProjectPublicDir,
  getProjectRendersDir,
  importProjectZip,
  listProjects,
  saveProject,
  seedInitialProjectIfEmpty,
} from './server/projectStore';
import {analyzeRemotionTsx} from './server/remotionAnalyzer';
import {
  cancelRenderJob,
  getJobStatus,
  startRenderJob,
  subscribeToJob,
} from './server/renderEngine';
import {STARTER_TEMPLATES} from './server/templates';

const PORT = Number(process.env.PORT) || 3000;

ensureWorkspaceDirs();
seedInitialProjectIfEmpty();

const ALLOWED_ASSET_EXTS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.svg',
  '.avif',
  '.mp3',
  '.wav',
  '.aac',
  '.m4a',
  '.ogg',
  '.flac',
  '.mp4',
  '.webm',
  '.mov',
  '.ttf',
  '.otf',
  '.woff',
  '.woff2',
]);

const uploadMemory = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 50 * 1024 * 1024, // 50 MB per upload
  },
});

async function createApp() {
  const app = express();
  app.use(express.json({limit: '10mb'}));

  // Health
  app.get('/api/health', (_req, res) => {
    res.json({ok: true, service: 'MotionForge AI'});
  });

  app.get('/api/health/browser', async (_req, res) => {
    try {
      const info = await ensureBrowserRuntimeReady();
      res.json({ok: true, browser: info});
    } catch (err) {
      res.status(500).json({
        ok: false,
        cached: getCachedBrowserRuntime(),
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  // Templates
  app.get('/api/templates', (_req, res) => {
    res.json({templates: STARTER_TEMPLATES});
  });

  // List projects
  app.get('/api/projects', (_req, res) => {
    try {
      res.json({projects: listProjects()});
    } catch (err) {
      res.status(500).json({error: err instanceof Error ? err.message : 'Failed to list projects'});
    }
  });

  // Create project
  app.post('/api/projects', (req, res) => {
    try {
      const {name, description, templateId, code, settings} = req.body || {};
      const project = createProject({name, description, templateId, code, settings});
      res.status(201).json({project});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : 'Failed to create project'});
    }
  });

  // Import ZIP project
  app.post('/api/projects/import-zip', uploadMemory.single('archive'), async (req, res) => {
    try {
      if (!req.file) {
        res.status(400).json({error: 'يرجى اختيار ملف ZIP للاستيراد.'});
        return;
      }
      const project = await importProjectZip(req.file.buffer);
      res.status(201).json({project});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : 'فشل استيراد حزمة المشروع.'});
    }
  });

  // Get project detail
  app.get('/api/projects/:id', (req, res) => {
    try {
      const id = assertSafeId(req.params.id, 'projectId');
      const project = getProject(id);
      if (!project) {
        res.status(404).json({error: 'المشروع غير موجود.'});
        return;
      }
      res.json({project});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : 'Invalid project ID'});
    }
  });

  // Save project
  app.put('/api/projects/:id', (req, res) => {
    try {
      const id = assertSafeId(req.params.id, 'projectId');
      const {name, description, code, settings} = req.body || {};
      const updated = saveProject(id, {name, description, code, settings});
      if (!updated) {
        res.status(404).json({error: 'المشروع غير موجود.'});
        return;
      }
      res.json({project: updated});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : 'Failed to save project'});
    }
  });

  // Duplicate project
  app.post('/api/projects/:id/duplicate', (req, res) => {
    try {
      const id = assertSafeId(req.params.id, 'projectId');
      const duplicated = duplicateProject(id, req.body?.name);
      if (!duplicated) {
        res.status(404).json({error: 'المشروع غير موجود.'});
        return;
      }
      res.status(201).json({project: duplicated});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : 'Failed to duplicate project'});
    }
  });

  // Delete project
  app.delete('/api/projects/:id', (req, res) => {
    try {
      const id = assertSafeId(req.params.id, 'projectId');
      const deleted = deleteProject(id);
      if (!deleted) {
        res.status(404).json({error: 'المشروع غير موجود.'});
        return;
      }
      res.json({ok: true});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : 'Failed to delete project'});
    }
  });

  // Export project ZIP
  app.get('/api/projects/:id/export', async (req, res) => {
    try {
      const id = assertSafeId(req.params.id, 'projectId');
      const exported = await exportProjectZip(id);
      if (!exported) {
        res.status(404).json({error: 'المشروع غير موجود.'});
        return;
      }
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename*=UTF-8''${encodeURIComponent(exported.fileName)}`
      );
      res.send(exported.buffer);
    } catch (err) {
      res.status(500).json({error: err instanceof Error ? err.message : 'Export failed'});
    }
  });

  // Upload assets into project public/
  app.post('/api/projects/:id/assets', uploadMemory.array('files', 20), (req, res) => {
    try {
      const id = assertSafeId(req.params.id, 'projectId');
      const project = getProject(id);
      if (!project) {
        res.status(404).json({error: 'المشروع غير موجود.'});
        return;
      }

      const files = (req.files as Express.Multer.File[]) || [];
      if (files.length === 0) {
        res.status(400).json({error: 'لم يتم تحديد ملفات للرفع.'});
        return;
      }

      const publicDir = getProjectPublicDir(id);
      fs.mkdirSync(publicDir, {recursive: true});

      for (const f of files) {
        const safeName = assertSafeFileName(f.originalname);
        const ext = path.extname(safeName).toLowerCase();
        if (!ALLOWED_ASSET_EXTS.has(ext)) {
          res.status(400).json({
            error: `امتداد الملف "${ext}" غير مدعوم. الامتدادات المدعومة: صور، صوت، فيديو، وخطوط.`,
          });
          return;
        }
        const targetPath = safeResolveInside(publicDir, safeName);
        fs.writeFileSync(targetPath, f.buffer);
      }

      const updated = getProject(id);
      res.json({assets: updated?.assets ?? []});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : 'Asset upload failed'});
    }
  });

  // Serve asset file
  app.get('/api/projects/:id/assets/:fileName', (req, res) => {
    try {
      const id = assertSafeId(req.params.id, 'projectId');
      const safeName = assertSafeFileName(req.params.fileName);
      const target = safeResolveInside(getProjectPublicDir(id), safeName);
      if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
        res.status(404).json({error: 'Asset not found'});
        return;
      }
      res.sendFile(target);
    } catch {
      res.status(400).json({error: 'Invalid asset path'});
    }
  });

  // Delete asset file
  app.delete('/api/projects/:id/assets/:fileName', (req, res) => {
    try {
      const id = assertSafeId(req.params.id, 'projectId');
      const deleted = deleteAsset(id, req.params.fileName);
      if (!deleted) {
        res.status(404).json({error: 'الملف غير موجود.'});
        return;
      }
      const updated = getProject(id);
      res.json({assets: updated?.assets ?? []});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : 'Failed to delete asset'});
    }
  });

  // Analyze TSX
  app.post('/api/projects/:id/analyze', async (req, res) => {
    try {
      const id = assertSafeId(req.params.id, 'projectId');
      const project = getProject(id);
      if (!project) {
        res.status(404).json({error: 'المشروع غير موجود.'});
        return;
      }
      const code = typeof req.body?.code === 'string' ? req.body.code : project.code;
      const result = await analyzeRemotionTsx(code, getProjectPublicDir(id));
      res.json(result);
    } catch (err) {
      res.status(500).json({error: err instanceof Error ? err.message : 'Analysis failed'});
    }
  });

  // Compile TSX for live @remotion/player preview
  app.post('/api/projects/:id/compile-preview', async (req, res) => {
    try {
      const id = assertSafeId(req.params.id, 'projectId');
      const project = getProject(id);
      if (!project) {
        res.status(404).json({error: 'المشروع غير موجود.'});
        return;
      }
      const code = typeof req.body?.code === 'string' ? req.body.code : project.code;
      const result = await compileTsxForLivePreview(code, getProjectPublicDir(id));
      res.json(result);
    } catch (err) {
      res.status(500).json({error: err instanceof Error ? err.message : 'Preview compile failed'});
    }
  });

  // Start real Remotion MP4 render job
  app.post('/api/projects/:id/render', (req, res) => {
    try {
      const id = assertSafeId(req.params.id, 'projectId');
      const {code, settings} = req.body || {};
      const status = startRenderJob(id, code, settings);
      res.status(202).json({job: status});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : 'Failed to start render'});
    }
  });

  // Poll job status
  app.get('/api/renders/jobs/:jobId', (req, res) => {
    const status = getJobStatus(req.params.jobId);
    if (!status) {
      res.status(404).json({error: 'مهمة الرندر غير موجودة.'});
      return;
    }
    res.json({job: status});
  });

  // SSE stream for render progress & logs
  app.get('/api/renders/jobs/:jobId/stream', (req, res) => {
    const jobId = req.params.jobId;
    const status = getJobStatus(jobId);
    if (!status) {
      res.status(404).json({error: 'مهمة الرندر غير موجودة.'});
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    const heartbeat = setInterval(() => {
      if (!res.writableEnded) {
        res.write(': keepalive\n\n');
      }
    }, 5000);

    const unsubscribe = subscribeToJob(jobId, (update) => {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify(update)}\n\n`);
      }
      if (
        update.phase === 'complete' ||
        update.phase === 'error' ||
        update.phase === 'cancelled'
      ) {
        clearInterval(heartbeat);
        setTimeout(() => {
          if (!res.writableEnded) {
            res.end();
          }
        }, 150);
      }
    });

    req.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
    });
  });

  // Cancel render job
  app.post('/api/renders/jobs/:jobId/cancel', (req, res) => {
    const cancelled = cancelRenderJob(req.params.jobId);
    if (!cancelled) {
      res.status(404).json({error: 'تعذر إلغاء المهمة أو أنها منتهية بالفعل.'});
      return;
    }
    res.json({ok: true});
  });

  // Serve or download rendered MP4
  app.get('/api/projects/:id/renders/:fileName', (req, res) => {
    try {
      const id = assertSafeId(req.params.id, 'projectId');
      const safeName = assertSafeFileName(req.params.fileName);
      const target = safeResolveInside(getProjectRendersDir(id), safeName);
      if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
        res.status(404).json({error: 'ملف الفيديو غير موجود.'});
        return;
      }

      if (req.query.download === '1') {
        res.download(target, safeName);
      } else {
        res.sendFile(target);
      }
    } catch {
      res.status(400).json({error: 'Invalid render file path'});
    }
  });

  // Mount Vite dev server in development or static dist/ in production
  if (process.env.NODE_ENV !== 'production') {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MotionForge AI server running on http://0.0.0.0:${PORT}`);
    // Pre-verify / self-provision Chrome Headless shared libs asynchronously on boot
    void ensureBrowserRuntimeReady((msg) => console.log(`[BrowserRuntime] ${msg}`)).catch((err) => {
      console.warn('[BrowserRuntime]', err instanceof Error ? err.message : String(err));
    });
  });
}

createApp().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
