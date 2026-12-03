import './workspace-environment.mjs';
import { disposableRoot } from '../studio/workspace/workspace-storage.mjs';
import { cpSync, lstatSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, resolve, relative, isAbsolute } from 'node:path';

import react from '@vitejs/plugin-react';
import { build as viteBuild } from 'vite';
import { mikktspaceBundlePlugin } from './mikktspace-bundle-plugin.mjs';
import { copyInstalledAuthoringFixtures } from './copy-installed-authoring-fixtures.mjs';
import { includeInstalledAndroidPlatform } from './install-android-player-platform.mjs';

// Use the same embedded algorithm in Node bundles and renderer workers.
const build = (options) =>
  viteBuild({
    cacheDir: resolve(disposableRoot, 'vite-electron'),
    ...options,
    // Isolated development bundles do not have the installed ../../../ layout.
    // Bind their tools to this build's trusted framework root, never a project
    // payload or the working directory of a spawned service. Release/default
    // bundles retain their relocatable installed layout.
    define: {
      ...options.define,
      __AIGAME_ISOLATED_FRAMEWORK_ROOT__: process.env.AIGAME_STUDIO_BUILD_OUTPUT
        ? JSON.stringify(root)
        : 'undefined',
    },
    plugins: [mikktspaceBundlePlugin(), ...(options.plugins ?? [])],
    worker: {
      ...options.worker,
      plugins: () => [
        mikktspaceBundlePlugin(),
        ...(options.worker?.plugins?.() ?? []),
      ],
    },
  });

const root = resolve(process.cwd());
const outputRoot = process.env.AIGAME_STUDIO_BUILD_OUTPUT
  ? resolve(process.env.AIGAME_STUDIO_BUILD_OUTPUT)
  : resolve(root, 'dist', 'electron');
if (process.env.AIGAME_STUDIO_BUILD_OUTPUT) {
  const inside = relative(resolve(root, 'artifacts'), outputRoot);
  const scratch = relative(disposableRoot, outputRoot);
  if ((!inside || inside.startsWith('..') || isAbsolute(inside)) && (!scratch || scratch.startsWith('..') || isAbsolute(scratch)))
    throw new Error(
      'Isolated Electron output must be a child of workspace artifacts or disposable storage.',
    );
}
const external = (id) =>
  id === 'electron' || id === 'typescript' || id.startsWith('node:');

for (let dir=outputRoot; relative(root,dir); dir=dirname(dir)) {
  if (dir===dirname(dir) || lstatSync(dir,{throwIfNoEntry:false})?.isSymbolicLink()) throw Error('Redirected Electron build output: '+dir);
}
rmSync(outputRoot, { recursive: true, force: true });

await build({
  configFile: false,
  build: {
    outDir: resolve(outputRoot, 'runtime-owner-worker'),
    emptyOutDir: true,
    target: 'node22',
    sourcemap: true,
    lib: {
      entry: resolve(root, 'studio/workspace/runtime-owner-worker.ts'),
      formats: ['es'],
      fileName: () => 'worker.js',
    },
    rolldownOptions: { external },
  },
});

await build({
  configFile: false,
  build: {
    outDir: resolve(outputRoot, 'capability-test-worker'),
    emptyOutDir: true,
    target: 'node22',
    sourcemap: true,
    lib: {
      entry: resolve(root, 'studio/capabilities/installed-sdk-test-worker.ts'),
      formats: ['es'],
      fileName: () => 'worker.js',
    },
    rolldownOptions: { external },
  },
});

await build({
  configFile: false,
  build: {
    outDir: resolve(outputRoot, 'authoring-test'),
    emptyOutDir: true,
    target: 'node22',
    sourcemap: true,
    lib: {
      entry: resolve(
        root,
        'studio/capabilities/installed-authoring-test-worker.ts',
      ),
      formats: ['es'],
      fileName: () => 'worker.js',
    },
    rolldownOptions: { external },
  },
});

await build({
  configFile: false,
  build: {
    outDir: resolve(outputRoot, 'player-diagnostic-worker'),
    emptyOutDir: true,
    target: 'node22',
    sourcemap: true,
    lib: {
      entry: resolve(root, 'studio/workspace/player-diagnostic-worker.ts'),
      formats: ['es'],
      fileName: () => 'worker.js',
    },
    rolldownOptions: { external },
  },
});

await build({
  configFile: false,
  build: {
    outDir: resolve(outputRoot, 'native-session-worker'),
    emptyOutDir: true,
    target: 'node22',
    sourcemap: true,
    lib: {
      entry: resolve(root, 'studio/workspace/runtime-session-worker.ts'),
      formats: ['es'],
      fileName: () => 'worker.js',
    },
    rolldownOptions: { external },
  },
});

await build({
  configFile: false,
  build: {
    outDir: resolve(outputRoot, 'native-ui-process-worker'),
    emptyOutDir: true,
    target: 'node22',
    sourcemap: true,
    lib: {
      entry: resolve(
        root,
        'studio/runtime-host/adapters/native-ui-process-worker.ts',
      ),
      formats: ['es'],
      fileName: () => 'worker.js',
    },
    rolldownOptions: { external },
  },
});

await build({
  configFile: false,
  build: {
    outDir: resolve(outputRoot, 'completion-refresh-worker'),
    emptyOutDir: true,
    target: 'node22',
    sourcemap: true,
    lib: {
      entry: resolve(root, 'studio/electron/completion-refresh-worker.ts'),
      formats: ['es'],
      fileName: () => 'worker.js',
    },
    rolldownOptions: { external },
  },
});

await build({
  configFile: false,
  build: {
    outDir: resolve(outputRoot, 'import-preview-worker'),
    emptyOutDir: true,
    target: 'node22',
    sourcemap: true,
    lib: {
      entry: resolve(root, 'studio/model/model-import-preview-worker.ts'),
      formats: ['es'],
      fileName: () => 'worker.js',
    },
    rolldownOptions: { external },
  },
});

await build({
  configFile: false,
  build: {
    outDir: resolve(outputRoot, 'animation-query-worker'),
    emptyOutDir: true,
    target: 'node22',
    sourcemap: true,
    lib: {
      entry: resolve(root, 'studio/animation/animation-query-process.ts'),
      formats: ['es'],
      fileName: () => 'worker.js',
    },
    rolldownOptions: { external },
  },
});

await build({
  configFile: false,
  build: {
    outDir: resolve(outputRoot, 'scene-render-worker'),
    emptyOutDir: true,
    target: 'node22',
    sourcemap: true,
    lib: {
      entry: resolve(root, 'studio/workspace/scene-render-worker.ts'),
      formats: ['es'],
      fileName: () => 'worker.js',
    },
    rolldownOptions: { external },
  },
});

await build({
  configFile: false,
  build: {
    outDir: resolve(outputRoot, 'changeset-preview-worker'),
    emptyOutDir: true,
    target: 'node22',
    sourcemap: true,
    lib: {
      entry: resolve(root, 'studio/workspace/changesets/preview-worker.ts'),
      formats: ['es'],
      fileName: () => 'worker.js',
    },
    rolldownOptions: { external },
  },
});

await build({
  configFile: false,
  build: {
    outDir: resolve(outputRoot, 'workspace-lock-worker'),
    emptyOutDir: true,
    target: 'node22',
    sourcemap: true,
    lib: {
      entry: resolve(
        root,
        'studio',
        'workspace',
        'workspace-write-lock-worker.ts',
      ),
      formats: ['es'],
      fileName: () => 'worker.js',
    },
    rolldownOptions: { external },
  },
});

await build({
  configFile: false,
  build: {
    outDir: resolve(outputRoot, 'model-worker'),
    emptyOutDir: true,
    target: 'node22',
    sourcemap: true,
    lib: {
      entry: resolve(root, 'studio', 'model', 'model-build-worker.ts'),
      formats: ['es'],
      fileName: () => 'worker.js',
    },
    rolldownOptions: { external },
  },
});

await build({
  configFile: false,
  build: {
    outDir: resolve(outputRoot, 'compute-service'),
    emptyOutDir: true,
    target: 'node22',
    sourcemap: true,
    lib: {
      entry: resolve(root, 'studio/workspace/compute-service-host.ts'),
      formats: ['es'],
      fileName: () => 'host.js',
    },
    rolldownOptions: { external },
  },
});

await build({
  configFile: false,
  build: {
    outDir: resolve(outputRoot, 'main'),
    emptyOutDir: true,
    target: 'node22',
    sourcemap: true,
    lib: {
      entry: resolve(root, 'studio', 'electron', 'main.ts'),
      formats: ['es'],
      fileName: () => 'main.js',
    },
    rolldownOptions: { external },
  },
});

await build({
  configFile: false,
  build: {
    outDir: resolve(outputRoot, 'engine-mcp'),
    emptyOutDir: true,
    target: 'node22',
    sourcemap: true,
    lib: {
      entry: resolve(root, 'studio', 'server', 'engine-mcp-server.ts'),
      formats: ['es'],
      fileName: () => 'server.js',
    },
    rolldownOptions: { external },
  },
});

await build({
  configFile: false,
  build: {
    outDir: resolve(outputRoot, 'preload'),
    emptyOutDir: true,
    target: 'node22',
    sourcemap: true,
    lib: {
      entry: resolve(root, 'studio', 'electron', 'preload.ts'),
      formats: ['cjs'],
      fileName: () => 'preload.cjs',
    },
    rolldownOptions: { external },
  },
});

await build({
  configFile: false,
  root: resolve(root, 'studio', 'electron', 'renderer'),
  base: './',
  plugins: [react()],
  build: {
    outDir: resolve(outputRoot, 'renderer'),
    emptyOutDir: true,
    target: 'chrome142',
    sourcemap: true,
  },
});

copyInstalledAuthoringFixtures(root, outputRoot);
includeInstalledAndroidPlatform(root, outputRoot);
const androidWorkerRoot = resolve(outputRoot, 'android-package-worker');
await build({
  configFile: false,
  build: {outDir: androidWorkerRoot, emptyOutDir: true, target:'node22',
    lib:{entry:resolve(root,'studio/workspace/android-package-worker.mjs'),formats:['es'],fileName:()=>'worker.js'},
    rolldownOptions:{external}},
});
for (const name of ['package.mjs', 'native-dependencies.mjs', 'AndroidManifest.xml', 'Info.plist', 'toolchain.json']) {
  const path = 'packaging/mobile/' + name;
  cpSync(resolve(root,path), resolve(androidWorkerRoot,'framework',path));
}
cpSync(resolve(root,'packaging/mobile/startup-res'),resolve(androidWorkerRoot,'framework/packaging/mobile/startup-res'),{recursive:true});
const storageModule = 'studio/workspace/workspace-storage.mjs';
cpSync(resolve(root,storageModule), resolve(androidWorkerRoot,'framework',storageModule));
const activityPath = 'crates/platform/drivers/src/mobile/java/com/aigame/player/GameActivity.java';
cpSync(resolve(root,activityPath), resolve(androidWorkerRoot,'framework',activityPath));
// Optional authoring executable payload belongs only to Studio, never Player packages.
mkdirSync(resolve(outputRoot, 'external-art'), { recursive: true });
cpSync(resolve(root, 'studio/external-art/blender/character.py'), resolve(outputRoot, 'external-art/character.py'));
const brandOutput = resolve(outputRoot, 'renderer', 'brand');
mkdirSync(brandOutput, { recursive: true });
for (const name of [
  'forgepilot-icon.svg',
  'forgepilot-512.png',
  'forgepilot.ico',
]) {
  cpSync(resolve(root, 'assets', 'brand', name), resolve(brandOutput, name));
}
console.log(`[electron] built ${outputRoot}`);
