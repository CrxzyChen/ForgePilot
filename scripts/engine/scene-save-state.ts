import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

/** Evidence decoding only. Admission and solver restoration remain in runtime. */
export function sceneSaveState(data: unknown) {
  const save = data as {
    checkpointJson?: string;
    checkpoint?: { base64: string; version: string };
    physicsCheckpoint?: { base64: string; version: string };
  };
  let checkpoint: Record<string, unknown>;
  let magic: string | undefined;
  if (typeof save.checkpointJson === 'string') {
    checkpoint = JSON.parse(save.checkpointJson);
  } else {
    const transfer = save.checkpoint ?? save.physicsCheckpoint;
    assert(transfer);
    assert.equal(transfer.version, 'native-physics-transfer/1');
    const bytes = Buffer.from(transfer.base64, 'base64');
    assert.equal(bytes.toString('base64'), transfer.base64);
    assert(bytes.length >= 48 && bytes.length <= 4 * 1024 ** 2);
    magic = bytes.subarray(0, 8).toString();
    assert(magic === 'AIGEXEC1' || magic === 'AIGEXEC2');
    const metadataBytes = bytes.readUInt32LE(8),
      solverBytes = bytes.readUInt32LE(12);
    assert(metadataBytes > 0 && solverBytes > 0);
    assert.equal(bytes.length, 48 + metadataBytes + solverBytes);
    const digest = createHash('sha256')
      .update(
        magic === 'AIGEXEC2'
          ? 'native-physics-execution-save/2'
          : 'native-physics-execution-save/1',
      )
      .update(bytes.subarray(8, 16))
      .update(bytes.subarray(48))
      .digest();
    assert.deepEqual(digest, bytes.subarray(16, 48));
    const metadata = JSON.parse(
      bytes.subarray(48, 48 + metadataBytes).toString(),
    );
    checkpoint = metadata.components;
    if (magic === 'AIGEXEC2') assert(metadata.navigation);
  }
  assert(
    checkpoint &&
      Array.isArray(checkpoint.components) &&
      Array.isArray(checkpoint.objects),
  );
  // The frozen fixtures select the 2D and 3D spatial checkpoint contracts.
  assert(checkpoint.version === 5 || checkpoint.version === 7);
  const { execution_revision: executionRevision, ...state } = checkpoint;
  assert.equal(typeof executionRevision, 'string');
  return {
    state,
    executionRevision,
    magic,
    scope:
      'semantic committed component/system/input/event state; solver continuity compared through complete save/restore within each host',
  };
}
