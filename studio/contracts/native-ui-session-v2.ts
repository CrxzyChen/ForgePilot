import type {
  NativeUiPublicationV2,
  NativeUiNodeV2,
} from "./native-ui-publication-v2.ts";

export type NativeUiPatchV2 = Readonly<{
  id: string;
  text?: string;
  visible?: boolean;
  enabled?: boolean;
}>;
export type NativeUiEventV2 =
  | Readonly<{
      type: "pointer_down" | "pointer_up";
      point: readonly [number, number];
    }>
  | Readonly<{
      type: "key_down";
      key: "tab" | "enter" | "space";
      shift: boolean;
    }>
  | Readonly<{ type: "key_up"; key: "tab" | "enter" | "space" }>
  | Readonly<{ type: "blur" }>;
/** Host resolves expected revisions/session identity at dispatch time. */
export type NativeUiCommandV2 =
  | Readonly<{ op: "snapshot" }>
  | Readonly<{ op: "observe"; ids: readonly string[] }>
  | Readonly<{ op: "resize"; viewport: readonly [number, number] }>
  | Readonly<{ op: "scroll"; id: string; offset: number }>
  | Readonly<{
      op: "wheel";
      point: readonly [number, number];
      delta: number;
      unit: 0 | 1 | 2;
    }>
  | (Readonly<{ op: "patch" }> & NativeUiPatchV2)
  | Readonly<{
      op: "patch_batch" | "patch_document";
      patches: readonly NativeUiPatchV2[];
    }>
  | Readonly<{ op: "input"; event: NativeUiEventV2 }>;
export type NativeUiHostReplyV2 = Readonly<{
  revision: number;
  publication?: NativeUiPublicationV2;
  nodes?: readonly NativeUiNodeV2[];
  routed?: Readonly<{ consumed: boolean; activated: string | null }>;
  consumed?: boolean;
}>;
/** Resolution acknowledges ordered delivery. On abort the consumer must cancel
 * pending work and must not later install a retired token's publication. */
export type NativeUiDeliveryV2 = (
  publication: NativeUiPublicationV2,
  signal: AbortSignal,
) => void | Promise<void>;
