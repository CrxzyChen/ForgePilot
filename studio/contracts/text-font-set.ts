/** text-font-set/1. Opaque project bytes are admitted before native Text parses them. */
export type TextFontSet = {
  version: 'text-font-set/1';
  id: string;
  fonts: Array<{id:string;path:string;sha256:string;bytes:number;index:number;variations:Record<string,number>}>;
  fallback: string[];
  language: string;
  direction: 'auto'|'ltr'|'rtl';
  features: Record<string,number>;
};
