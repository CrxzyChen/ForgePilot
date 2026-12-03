import {ProjectError} from '../../contracts/project.ts';

function invalid(): never {
  throw new ProjectError('NATIVE_CLIENT_RESPONSE', 'Invalid bounded binary pose frame.');
}

/** One request owns one reader. No frame bytes survive completion or retirement. */
export class NativeBinaryPoseFrame {
  readonly #prefix = Buffer.alloc(12);
  #prefixBytes = 0;
  #parts: Buffer[] = [];
  #size = 0;
  #expected: number | undefined;
  #jsonBytes = 0;
  readonly limit: number;
  constructor(limit: number) {this.limit = limit;}
  get bytes() {return this.#size;}
  push(chunk: Buffer): {json: string; body: Buffer} | undefined {
    this.#size += chunk.length;
    if (this.#size > this.limit) invalid();
    if (this.#prefixBytes < 12) {
      this.#prefixBytes += chunk.copy(this.#prefix, this.#prefixBytes, 0, 12 - this.#prefixBytes);
      if (this.#prefixBytes === 12) {
        this.#jsonBytes = this.#prefix.readUInt32LE(4);
        const bodyBytes = this.#prefix.readUInt32LE(8);
        this.#expected = 12 + this.#jsonBytes + bodyBytes;
        if (!this.#prefix.subarray(0,4).equals(Buffer.from('NBF1')) || this.#jsonBytes === 0
          || bodyBytes > 963072 || bodyBytes % 8 !== 0 || this.#expected > this.limit) invalid();
      }
    }
    if (this.#expected !== undefined && this.#size > this.#expected) invalid();
    this.#parts.push(chunk);
    if (this.#size !== this.#expected) return;
    const frame = this.#parts.length === 1 ? this.#parts[0]! : Buffer.concat(this.#parts, this.#size);
    this.#parts = [];
    return {json: frame.toString('utf8',12,12+this.#jsonBytes), body: frame.subarray(12+this.#jsonBytes)};
  }
}

/** Attaches only a byte view; numeric ownership/admission happens in the pose
 * decoder. It copies caller-owned buffers before any result becomes observable. */
export function attachNativePoseBody(reply: unknown, body: Buffer): void {
  if (!reply || typeof reply !== 'object') invalid();
  const envelope = reply as Record<string, unknown>;
  if (envelope.ok === false) {if (body.length !== 0) invalid(); return;}
  if (envelope.ok !== true || !envelope.result || typeof envelope.result !== 'object') invalid();
  const result = envelope.result as Record<string, unknown>;
  if (result.version !== 'native-advance-controller/1') invalid();
  if (result.pose === null) {if (body.length !== 0) invalid(); return;}
  if (!result.pose || typeof result.pose !== 'object' || Array.isArray(result.pose)) invalid();
  const pose = result.pose as Record<string, unknown>;
  const fields = ['version','observation','layouts','rawBytes'];
  if (Object.keys(pose).length !== fields.length || fields.some(k=>!Object.hasOwn(pose,k))
    || pose.version !== 'native-animation-pose-binary-f64/1' || pose.rawBytes !== body.length || body.length === 0) invalid();
  pose.values = body;
}
