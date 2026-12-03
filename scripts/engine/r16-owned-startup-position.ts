import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { hashFile } from './evidence.ts';

type Launch = { status: string; brokerPid: number; playerPid: number;
  birthFileTime100ns: string; startUtcTicks: string; requestSha256: string;
  observed: boolean; selectedMonitor: { dpi: number[] }; startupPosition: number[] };

export function validateOwnedStartup(value: Launch, brokerPid: number, requestHash: string, observed: boolean): void {
  assert.equal(value.status, 'CREATED_SUSPENDED');
  assert.equal(value.brokerPid, brokerPid);
  assert(Number.isSafeInteger(value.playerPid) && value.playerPid > 0 && value.playerPid !== brokerPid);
  assert(/^[0-9]{18}$/u.test(value.birthFileTime100ns));
  assert.equal(value.startUtcTicks, String(BigInt(value.birthFileTime100ns) + BigInt('504911232000000000')));
  assert.equal(value.requestSha256, requestHash);
  assert.equal(value.observed, observed);
  assert.deepEqual(value.selectedMonitor.dpi, [144, 144]);
  assert(value.startupPosition.length === 2 && value.startupPosition.every(v => Number.isSafeInteger(v) && v >= 0));
}

/** The facade addresses the real Native PID; streams/control belong to its owner. */
export async function launchOwnedPlayerAt144Dpi(binary: string, args: string[],
  env: NodeJS.ProcessEnv, directory: string, sourceHashes: Record<string, string>) {
  assert.deepEqual(args, ['--package', args[1], '--native-window-input-trace',
    '--native-audio-cursor-trace', '--profile-frames', '1320']);
  assert.equal(resolve(binary), resolve('target/release/ai-game-player.exe'));
  const observed = env.AI_GAME_PLAYER_OBSERVE_UI_WORK === '1';
  assert(observed || env.AI_GAME_PLAYER_OBSERVE_UI_WORK === undefined);
  mkdirSync(directory);
  const native = join(directory, 'native'); mkdirSync(native);
  const requestPath = join(directory, 'request.json');
  const request = { identity: 'r16-owned-player-startup-position/1', mode: 'relay',
    binary: resolve(binary), binarySha256: hashFile(binary), package: resolve(args[1]!),
    packageSha256: hashFile(args[1]!), output: resolve(native), sampledFrames: 1320, observed,
    inputs: sourceHashes };
  writeFileSync(requestPath, JSON.stringify(request, null, 2) + '\n');
  const requestHash = hashFile(requestPath);
  const broker = spawn('python', ['-X', 'utf8', 'scripts/engine/r16-owned-startup-position.py', requestPath],
    { env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  assert(broker.pid);
  const statePath = join(native, 'launch.json');
  let launch: Launch | undefined;
  try {
    const started = performance.now();
    while (!launch) {
      assert(broker.exitCode === null && broker.signalCode === null, 'STARTUP_OWNER_EXITED_BEFORE_CREATION');
      assert(performance.now() - started < 15000, 'STARTUP_OWNER_CREATION_TIMEOUT');
      if (existsSync(statePath)) {
        const value = JSON.parse(readFileSync(statePath, 'utf8')) as Launch;
        if (value.status === 'CREATED_SUSPENDED') launch = value;
      }
      if (!launch) await new Promise(yes => setTimeout(yes, 10));
    }
    validateOwnedStartup(launch, broker.pid, requestHash, observed);
    writeFileSync(join(directory, 'owned-start.json'), JSON.stringify(launch, null, 2) + '\n');
  } catch (error) {
    // Closing this owned control pipe causes the suspended-owner finally cleanup.
    broker.stdin.end();
    throw error;
  }
  const ownership = launch;
  const control = (command: 'resume' | 'terminate') => {
    if (broker.stdin.destroyed || broker.exitCode !== null || broker.signalCode !== null) return false;
    return broker.stdin.write(JSON.stringify({ command, pid: ownership.playerPid,
      birthFileTime100ns: ownership.birthFileTime100ns }) + '\n');
  };
  const child = {
    pid: ownership.playerPid, stdout: broker.stdout, stderr: broker.stderr,
    get exitCode() { return broker.exitCode; }, get signalCode() { return broker.signalCode; },
    once: broker.once.bind(broker), kill: () => control('terminate'),
  };
  // Caller installs the original trace listeners before Native renderer resume.
  setImmediate(() => control('resume'));
  return { child, owner: ownership,
    artifacts: [requestPath, join(directory, 'owned-start.json'), statePath] };
}
