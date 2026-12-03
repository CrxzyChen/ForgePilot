import type { NativeUiViewSummaryV2 } from "./native-ui-view-v2.ts";

/** Workspace-only metadata. Game UI protocol and runtime DTOs stay unchanged. */
export type NativeUiAuthoringView = NativeUiViewSummaryV2 &
  Readonly<{
    catalog?: Readonly<{source:string;version:string;document:string|null;bindings:readonly {node:string;action:string}[];stateBindings:readonly {node:string}[]}>;
    protectedNodes: readonly string[];
  }>;
