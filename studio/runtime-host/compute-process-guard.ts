import { spawn } from 'node:child_process';
import { isAbsolute } from 'node:path';
import { computeNativePath } from './compute-native-path.ts';

/** Call only from the dedicated service process, before accepting any work. */
export function startWindowsComputeGuard(
  ownerPid?: number,
  trustedExecutable?: string,
): Promise<{ pid: number }> {
  if (process.platform !== 'win32')
    throw new Error('Windows compute guard requested on another platform');
  if (
    trustedExecutable !== undefined &&
    (typeof trustedExecutable !== 'string' || !isAbsolute(trustedExecutable))
  )
    throw new Error('Expected an absolute trusted compute guard executable.');
  if (
    ownerPid !== undefined &&
    (!Number.isSafeInteger(ownerPid) ||
      ownerPid <= 0 ||
      ownerPid === process.pid)
  )
    throw new Error('Expected a distinct trusted owner PID.');
  return new Promise((resolve, reject) => {
    const child = spawn(
      trustedExecutable ?? computeNativePath('studio-compute-guard'),
      [
        '--parent',
        String(process.pid),
        ...(ownerPid === undefined ? [] : ['--owner', String(ownerPid)]),
      ],
      {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'ignore'],
        env: {
          SystemRoot: process.env.SystemRoot,
          WINDIR: process.env.WINDIR,
          NODE_ENV: 'production',
        },
      },
    );
    let ready = false;
    let output = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('Compute process guard did not become ready'));
    }, 3000);
    child.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once('exit', (code) => {
      clearTimeout(timer);
      if (!ready)
        reject(
          new Error(`Compute process guard failed before readiness (${code})`),
        );
      // On Windows the job handle closure already terminates the service.
      else process.exit(1);
    });
    child.stdout.on('data', (chunk: Buffer) => {
      output += chunk.toString('utf8');
      if (output === 'READY\n' || output === 'READY\r\n') {
        ready = true;
        clearTimeout(timer);
        child.stdout.destroy();
        child.unref();
        resolve({ pid: child.pid! });
      } else if (output.length > 64) {
        child.kill();
        reject(new Error('Invalid compute process guard handshake'));
      }
    });
  });
}
