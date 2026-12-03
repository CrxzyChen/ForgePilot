import { createWriteStream, fstatSync } from 'node:fs';
import { Socket } from 'node:net';

/** fd 1 belongs to the MCP process. McpOutput remains the sole queue/receipt
 * owner. POSIX pipe writes must wait for writable readiness after EAGAIN;
 * fs.WriteStream's immediate retry loop can fail while a healthy reader drains.
 * Windows retains its asynchronous fs writer; no process.stdout worker proxy. */
export function createMcpOutputStream() {
  if (process.platform !== 'win32') {
    const descriptor = fstatSync(1);
    if (descriptor.isFIFO() || descriptor.isSocket()) {
      return new Socket({ fd: 1, readable: false, writable: true });
    }
  }
  return createWriteStream('', { fd: 1, autoClose: false });
}
