import { ProjectError } from '../contracts/project.ts';

/** Frames originate in NativeRuntimeClient; never re-encode a parsed native reply. */
export function decodeNativeHostReply(
  op: string,
  message: { value?: unknown; nativeFrame?: unknown },
): unknown {
  const framed = op === 'advance' || op === 'checkpoint';
  if (!framed && message.nativeFrame === undefined) return message.value;
  try {
    if (
      !framed ||
      message.value !== undefined ||
      typeof message.nativeFrame !== 'string' ||
      message.nativeFrame.length > 256 * 1024 * 1024 ||
      Buffer.byteLength(message.nativeFrame, 'utf8') > 256 * 1024 * 1024
    )
      throw Error('Unexpected or oversized native frame.');
    const reply = JSON.parse(message.nativeFrame);
    if (
      !reply ||
      Array.isArray(reply) ||
      reply.ok !== true ||
      !Object.hasOwn(reply, 'result')
    )
      throw Error('Invalid native frame envelope.');
    return reply.result;
  } catch {
    throw new ProjectError(
      'NATIVE_HOST_PROTOCOL',
      'Invalid forwarded native reply.',
    );
  }
}
