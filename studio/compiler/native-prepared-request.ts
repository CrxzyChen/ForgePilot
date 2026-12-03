import { ProjectError } from '../contracts/project.ts';

export type NativePreparedRequest = Readonly<{ frame: string; bytes: number }>;
const packets = new WeakSet<object>();
let encodings = 0;
let encodedBytes = 0;

/** Own an immutable wire snapshot. This does not validate the native command. */
export function prepareNativeRequest(command: unknown): NativePreparedRequest {
  const frame = `${JSON.stringify({ protocol: 'native-session/6', command })}\n`;
  const packet = Object.freeze({ frame, bytes: Buffer.byteLength(frame) });
  packets.add(packet);
  encodings++;
  encodedBytes += packet.bytes;
  return packet;
}

/** Identity check prevents caller-provided sizes or getters entering queue accounting. */
export function readPreparedNativeRequest(
  value: unknown,
): NativePreparedRequest {
  if (!value || typeof value !== 'object' || !packets.has(value))
    throw new ProjectError(
      'NATIVE_CLIENT_REQUEST',
      'Unrecognized prepared request.',
    );
  return value as NativePreparedRequest;
}

export const nativePreparedRequestWork = () => ({ encodings, encodedBytes });
