import type {
  NativeUiImageResourceV2,
  NATIVE_UI_FONT_V2,
} from './native-ui-resources-v2.ts';

/** Private host-to-presentation transfer. Paths are never renderer inputs. */
export type NativeUiPresentationResourceV2 = Readonly<
  {
    token: string;
    bytes: Uint8Array<ArrayBuffer>;
  } & (
    | { kind: 'font'; metadata: typeof NATIVE_UI_FONT_V2; mime: 'font/ttf' }
    | {
        kind: 'image';
        metadata: NativeUiImageResourceV2;
        mime: 'image/png' | 'image/jpeg';
      }
  )
>;

/** Current-source verification for an exact font already resident in this renderer. */
export type NativeUiFontVerificationV2 = Readonly<{
  version: 'native-ui-font-verification/1';
  token: string;
  kind: 'font';
  metadata: typeof NATIVE_UI_FONT_V2;
  mime: 'font/ttf';
}>;
