import * as esbuild from 'esbuild';
import type {CompilePreviewResponse} from '../src/types/studio';
import {analyzeRemotionTsx, classifyRuntimeOrBundleError} from './remotionAnalyzer';

export async function compileTsxForLivePreview(
  code: string,
  publicDir: string
): Promise<CompilePreviewResponse> {
  const analysis = await analyzeRemotionTsx(code, publicDir);
  if (!analysis.ok || !analysis.config) {
    return {
      ok: false,
      warnings: analysis.warnings,
      error: analysis.error,
    };
  }

  try {
    const transformed = await esbuild.transform(code, {
      loader: 'tsx',
      jsx: 'automatic',
      format: 'cjs',
      target: 'es2020',
      sourcefile: 'composition.tsx',
    });

    return {
      ok: true,
      bundledCode: transformed.code,
      config: analysis.config,
      warnings: analysis.warnings,
    };
  } catch (err) {
    return {
      ok: false,
      warnings: analysis.warnings,
      error: classifyRuntimeOrBundleError(err, code),
    };
  }
}
