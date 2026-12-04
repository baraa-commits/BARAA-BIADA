import React from 'react';
import * as ReactJSXRuntime from 'react/jsx-runtime';
import * as ReactDOM from 'react-dom';
import * as Remotion from 'remotion';
import * as RemotionShapes from '@remotion/shapes';
import * as RemotionTransitions from '@remotion/transitions';
import * as RemotionTransitionsFade from '@remotion/transitions/fade';
import * as RemotionTransitionsSlide from '@remotion/transitions/slide';
import * as RemotionTransitionsWipe from '@remotion/transitions/wipe';
import * as RemotionTransitionsFlip from '@remotion/transitions/flip';
import * as RemotionTransitionsClockWipe from '@remotion/transitions/clock-wipe';
import * as LucideReact from 'lucide-react';

export interface LoadedComposition {
  Component: React.ComponentType<Record<string, unknown>>;
}

/**
 * Evaluates esbuild-compiled CJS code safely in browser memory using real installed
 * React, Remotion, @remotion/shapes, @remotion/transitions, and Lucide modules.
 * Overrides `staticFile` to resolve directly to the project's uploaded assets endpoint.
 */
export function loadCompiledComposition(
  bundledCode: string,
  projectId: string,
  preferredComponentName?: string
): LoadedComposition {
  const projectRemotion = {
    ...Remotion,
    staticFile: (assetPath: string) => {
      const clean = String(assetPath || '').replace(/^\/+/, '');
      const segments = clean.split('/').map((s) => encodeURIComponent(s));
      return `/api/projects/${encodeURIComponent(projectId)}/assets/${segments.join('/')}`;
    },
    registerRoot: () => {
      // No-op in browser Player preview; we render the Composition component directly
    },
  };

  const moduleMap: Record<string, unknown> = {
    react: React,
    'react/jsx-runtime': ReactJSXRuntime,
    'react-dom': ReactDOM,
    remotion: projectRemotion,
    '@remotion/shapes': RemotionShapes,
    '@remotion/transitions': RemotionTransitions,
    '@remotion/transitions/fade': RemotionTransitionsFade,
    '@remotion/transitions/slide': RemotionTransitionsSlide,
    '@remotion/transitions/wipe': RemotionTransitionsWipe,
    '@remotion/transitions/flip': RemotionTransitionsFlip,
    '@remotion/transitions/clock-wipe': RemotionTransitionsClockWipe,
    'lucide-react': LucideReact,
  };

  const customRequire = (id: string) => {
    if (id in moduleMap) {
      return moduleMap[id];
    }
    throw new Error(`Module "${id}" is not available in live preview.`);
  };

  const moduleObj: {exports: Record<string, unknown>} = {exports: {}};
  const fn = new Function('require', 'exports', 'module', bundledCode);
  fn(customRequire, moduleObj.exports, moduleObj);

  const exported = moduleObj.exports;
  let candidate: unknown = exported.default;

  if (typeof candidate !== 'function' && preferredComponentName) {
    candidate = exported[preferredComponentName];
  }

  if (typeof candidate !== 'function') {
    candidate = Object.values(exported).find(
      (val) => typeof val === 'function' && /^[A-Z]/.test((val as {name?: string}).name || '')
    );
  }

  if (typeof candidate !== 'function') {
    candidate = Object.values(exported).find((val) => typeof val === 'function');
  }

  if (typeof candidate !== 'function') {
    throw new Error('لم يتم العثور على مكون React صالح للتشغيل في المعاينة.');
  }

  return {
    Component: candidate as React.ComponentType<Record<string, unknown>>,
  };
}
