import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { engineMcpLaunch } from '../../studio/electron/engine-mcp-launch.ts';
import { nativeUiBackendIdentityV2 } from '../../studio/compiler/native-ui-backend-v2.ts';
import { ProjectError } from '../../studio/contracts/project.ts';
import { runEngineGate } from './evidence.ts';

const base = resolve('artifacts/engine-functional/r17-mcp-font-layout'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-02-mcp-launch-font', 'HOST_LAYOUT_AND_MISSING_FONT_ADMISSION', [
  ...['installed root', 'development root'].map((label, i) => ({ id: label, run() {
    const root = join(out, label); mkdirSync(join(root, i === 0 ? 'bin' : 'target/debug'), { recursive: true });
    const result = engineMcpLaunch(root, process.execPath, 'binding:fixture', { url: 'http://127.0.0.1:1', token: 'fixture-only' });
    const bin = join(root, i === 0 ? 'bin' : 'target/debug');
    assert.equal(result.command, join(bin, 'aigame-mcp.exe'));
    assert.equal(result.env.AIGAME_STUDIO_GAME_RUNTIME, join(bin, 'ai-game-player.exe'));
    assert.equal(result.env.AIGAME_STUDIO_WORLD_RUNTIME, join(bin, 'game-runtime.exe'));
    assert.equal(result.env.AIGAME_STUDIO_UI_FONT, join(root, 'third-party/ai-game-sans-sc/AIGameSansSC.ttf'));
    assert.equal(result.env.AIGAME_STUDIO_THREAD_BINDING, 'binding:fixture');
    assert.equal(result.env.AIGAME_STUDIO_ASSET_BROKER_TOKEN, 'fixture-only');
    assert.deepEqual(result.args, ['--project', '.']);
    return { explicitFont: true, nativeLayoutPreserved: true, bindingAndBrokerPreserved: true };
  } })),
  { id: 'missing-font-rejected-without-source-fallback', run() {
    const missing = engineMcpLaunch(join(out, 'absent-font'), process.execPath, '', null).env.AIGAME_STUDIO_UI_FONT;
    assert.throws(() => nativeUiBackendIdentityV2({ imageInspectorExecutable: process.execPath, uiFontPath: missing }), (error: unknown) => error instanceof ProjectError && error.code === 'NATIVE_UI_BACKEND_UNAVAILABLE' && (error.details as { path?: string }).path === missing);
    return { missingFontRejected: true, fallbackUsed: false, scope: 'Actual compiler backend identity admission; not full RPC or native execution' };
  } },
], [process.argv[1]!, 'studio/electron/engine-mcp-launch.ts', 'studio/compiler/native-ui-backend-v2.ts', 'docs/design/R17-MCP-INSTALLED-FONT-CONTRACT-v1.json']);
