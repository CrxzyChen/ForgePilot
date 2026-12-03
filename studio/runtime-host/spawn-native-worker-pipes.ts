import { openSync, closeSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { nativeWorkerPipeNames, type NativeWorkerPipes } from './worker-native-pipe-process.ts';

/** Only startup opens handles on the parent event loop. The child inherits its
 * standard streams; the parent retains the real process handle for retirement. */
export function spawnNativeWorkerPipes(executable: string, root: string, pipes: NativeWorkerPipes, args: string[] = []) {
  if (process.platform !== 'win32') throw Error('NATIVE_WORKER_PIPE_PLATFORM_UNAVAILABLE');
  const names = nativeWorkerPipeNames(pipes), fds: number[] = [];
  try {
    if(pipes.version==='native-worker-pipes/2'){
      fds.push(openSync(names[0]!, 'r'));
      fds.push(openSync(names[1]!, 'w'));
      fds.push(openSync(names[2]!, 'w'));
    }else{
      fds.push(openSync(names[0]!, 'r+'));
      fds.push(openSync(names[1]!, 'w'));
    }
    return spawn(executable, args, {
      cwd: root, windowsHide: true, stdio: pipes.version==='native-worker-pipes/2'?[fds[0]!,fds[1]!,fds[2]!]:[fds[0]!, fds[0]!, fds[1]!],
      env: { SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR, NODE_ENV: 'production' },
    });
  } finally {
    for (const fd of fds) closeSync(fd);
  }
}
