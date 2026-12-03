import type {
  NativeUiNodeDescriptorV2,
  NativeUiPublicationV2,
  NativeUiPaintSelection,
} from "./native-ui-publication-v2.ts";
import type { NativeUiStatePublication } from "./native-ui-protocol.ts";
import type {
  NativeUiImageResourceV2,
  NATIVE_UI_FONT_V2,
} from "./native-ui-resources-v2.ts";

export type NativeUiViewSummaryV2 = Readonly<{
  presentation?: NativeUiPaintSelection;
  version: "native-ui-view/2";
  token: string;
  source: Readonly<{ source: string; sha256: string; bytes: number }>;
  nodes: readonly NativeUiNodeDescriptorV2[];
  font: typeof NATIVE_UI_FONT_V2 | null;
  projectFont?: Readonly<{id:string;faces:readonly Readonly<{id:string;sha256:string;bytes:number}>[]}>;
  images: readonly NativeUiImageResourceV2[];
  observeWork: boolean;
}>;
export type NativeUiPresentationPublication =
  NativeUiStatePublication | NativeUiPublicationV2;
