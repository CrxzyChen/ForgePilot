import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';
import { runEngineGate, hashFile } from './evidence.ts';

const rust = verifiedRustRegression();
const base = 'artifacts/engine-functional/r16-release-runtime-build';
mkdirSync(base, { recursive: true });
const out = mkdtempSync(resolve(base, 'run-'));
const artifacts: string[] = [];
await runEngineGate('R16', 'r16-game-ui-audio/1', 'release-runtime-build',
  'CURRENT_RELEASE_BINARY_PREPARATION_NOT_PERFORMANCE_QUALIFICATION', [{
    id: 'locked-current-release-game-runtime',
    async run() {
      const args = ['build', '--locked', '--release', '-p', 'ai-game-runtime', '--bin', 'game-runtime'];
      const start = Date.now();
      const child = spawn('cargo', args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      let stdout = '', stderr = '';
      child.stdout.on('data', chunk => { stdout += chunk; });
      child.stderr.on('data', chunk => { stderr += chunk; process.stdout.write(chunk); });
      const exit = await new Promise<number | null>((yes, no) => {
        child.once('close', yes); child.once('error', no);
      });
      const command = join(out, 'build.json');
      writeFileSync(command, JSON.stringify({ executable: 'cargo', args, exit, stdout, stderr,
        elapsedMs: Date.now() - start, scope: 'Compilation time excluded from runtime cold-ready.' }, null, 2));
      artifacts.push(command);
      assert.equal(exit, 0, stderr);
      const binary = 'target/release/game-runtime.exe';
      artifacts.push(binary);
      return { binary, sha256: hashFile(binary), command, currentRust: rust.report };
    },
  }], [process.argv[1]!, ...nativeRuntimeEvidenceSources(), rust.report], () => artifacts);
