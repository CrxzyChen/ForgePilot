import { bundledCapabilitySchemaIds } from './capability-schema-validator.ts';
import type { CapabilityReferences } from './capability-admission.ts';
import { gameSdkOperationNames } from '../../sdk/game-sdk/description.ts';
import { installedCapabilityTests } from './installed-capability-test-catalog.ts';

/** Host composition only. Commands come from the dispatcher, never project input. */
export function bundledCapabilityReferences(
  commands: readonly string[],
): CapabilityReferences {
  return {
    scope: 'bundled-runtime',
    schemas: new Set(bundledCapabilitySchemaIds()),
    commands: new Set(commands),
    // A package script name is not an installed test implementation or passed evidence.
    tests: new Set(installedCapabilityTests().map((test) => test.id)),
    sdk: new Map([['game-runtime', gameSdkOperationNames()]]),
  };
}
