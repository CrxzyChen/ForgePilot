export const NATIVE_HIERARCHY_TEST = 'native:hierarchy-authoring/1';
export const NATIVE_CAPABILITY_LIFECYCLE_TEST = 'native:capability-lifecycle/1';
export const NATIVE_ANIMATION_TEST = 'native:animation-authoring/1';
export const NATIVE_UI_TEST = 'native:ui-authoring/1';
export const NATIVE_PREFAB_TEST = 'native:prefab-authoring/1';
export const NATIVE_3D_TEST = 'native:3d-authoring/1';

export function authoringRecipeMode(recipe: string) {
  if (recipe === NATIVE_CAPABILITY_LIFECYCLE_TEST) return 'capability' as const;
  if (recipe === NATIVE_HIERARCHY_TEST) return 'hierarchy' as const;
  if (recipe === NATIVE_ANIMATION_TEST) return 'animation' as const;
  if (recipe === NATIVE_UI_TEST) return 'ui' as const;
  if (recipe === NATIVE_PREFAB_TEST) return 'prefab' as const;
  if (recipe === NATIVE_3D_TEST) return '3d' as const;
  throw new Error('Unknown installed authoring recipe.');
}

/** Host-only observability for ownership verification, never a tool argument. */
export type AuthoringTestProcessEvent =
  | { type: 'spawned'; pid: number; root: string }
  | { type: 'ready'; pid: number; guardPid: number }
  | { type: 'mcp-started'; pid: number };
