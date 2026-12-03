/** Isolated fine phases within the existing Worker request; no changed semantics. */
import {workerReplyPatches} from './worker-reply-patches.mjs';
import {hostReceiptPatches} from './host-receipt-patches.mjs';
export const poseBoundaryPatches=structuredClone({...hostReceiptPatches,...workerReplyPatches});
const o='(globalThis as any).__n08WorkerWait';
const mark=n=>`if(${o}?.requestId)${o}.mark(${n});`;
poseBoundaryPatches['runtime-session-worker.ts'][0][1]=poseBoundaryPatches['runtime-session-worker.ts'][0][1]
 .replace('new WorkerWaitObserver();','new WorkerWaitObserver({capacity:393216,gcCapacity:4096});');
poseBoundaryPatches['native-project-session.ts'].push(
 ['        const requests = result.failure === null ? copyNativeAnimationPoseRequests(combined.poseRequests(this.#projection!)) : undefined;',
  `${mark(60)}const requests = result.failure === null ? copyNativeAnimationPoseRequests(combined.poseRequests(this.#projection!)) : undefined;${mark(61)}`],
 ['        validateAdvanceControllerPresentation(envelope, requests);',`        validateAdvanceControllerPresentation(envelope, requests);${mark(62)}`],
 ['          if (this.#closed) throw new ProjectError(\'NATIVE_LIFECYCLE_CLOSED\', \'Session closed before controller publication.\');',
  `${mark(69)}if (this.#closed) throw new ProjectError('NATIVE_LIFECYCLE_CLOSED', 'Session closed before controller publication.');`],
 ['          combined.acceptControllerPacket!(packet);',`          ${mark(70)}combined.acceptControllerPacket!(packet);${mark(71)}`],
);
poseBoundaryPatches['native-pose-layout-transport.ts']=[
 ['  const wire = record(value,',`  ${mark(63)}const wire = record(value,`],
 ['  return decodeCommittedPoseTransport(',`  ${mark(64)}return decodeCommittedPoseTransport(`],
];
poseBoundaryPatches['native-animation-pose-transport.ts']=[
 ['  let values: ArrayBuffer;',`  ${mark(65)}let values: ArrayBuffer;`],
 ['  const packet = ownTransferredPresentationNativeControllerRender(',`  ${mark(66)}const packet = ownTransferredPresentationNativeControllerRender(`],
 ['  const observation = packet.observation;',`  ${mark(67)}const observation = packet.observation;`],
 ['  return packet;',`  ${mark(68)}return packet;`],
];
