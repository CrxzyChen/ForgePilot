import type { NativeMaterialBinding } from '../../contracts/native-material-binding.ts';
import { validateNativeMaterialBinding } from '../../resource-validation/native-material-policy.ts';
import { isPrivateRuntimeRenderData } from '../../workspace/native-runtime-publication.ts';

// No material, resource or device is retained. Structural validation remains
// valid while the private receiver's same immutable object is alive.
const admitted = new WeakSet<object>();
export function validatePresentationNativeMaterial(
  value: unknown,
): asserts value is NativeMaterialBinding {
  const privateData = isPrivateRuntimeRenderData(value);
  if (privateData && admitted.has(value)) return;
  validateNativeMaterialBinding(value);
  if (privateData) admitted.add(value);
}
