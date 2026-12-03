import {
  NATIVE_UI_FONT_V2,
  type NativeUiImageResourceV2,
} from '../../contracts/native-ui-resources-v2.ts';
import type { NativeUiViewSummaryV2 } from '../../contracts/native-ui-view-v2.ts';
import type { NativeUiFontVerificationV2, NativeUiPresentationResourceV2 } from '../../contracts/native-ui-presentation-resource-v2.ts';
import {
  parseNativeUiFontCoverageV2,
  type NativeUiFontCoverageV2,
} from '../../resource-validation/native-ui-font-v2.ts';

type Read = (id: string) => Promise<NativeUiPresentationResourceV2>;
type VerifyFont = (id: string) => Promise<NativeUiFontVerificationV2>;
const pinnedFamily = `NativeUiPinned_${NATIVE_UI_FONT_V2.sha256}`;
type PinnedFace = {
  face: FontFace;
  coverage: NativeUiFontCoverageV2;
  owners: number;
};
type FontLease = { coverage: NativeUiFontCoverageV2; release(): void };
let pinnedFace: PinnedFace | undefined;
let pinnedLoad: Promise<PinnedFace> | undefined;
let fontRealizations = 0;
/** One immutable engine font per renderer document, keyed by the frozen hash.
 * Keep its loaded face for reuse, but register it only while a view owns it.
 * This is an explicit one-entry warm cache, not a claim of zero font residency.
 * Each acquisition still follows the requesting view's byte/hash/token checks.
 * Failed loads evict; a new engine font version requires a new renderer bundle. */
async function acquirePinnedFont(
  bytes: Uint8Array<ArrayBuffer>,
  assertLive: () => void,
): Promise<FontLease> {
  const load = (pinnedLoad ??= (async () => {
    const coverage = parseNativeUiFontCoverageV2(bytes);
    const face = new FontFace(pinnedFamily, bytes, {
      style: 'normal',
      weight: '400',
    });
    fontRealizations++;
    await face.load();
    return (pinnedFace = { face, coverage, owners: 0 });
  })());
  let resident: PinnedFace;
  try {
    resident = await load;
  } catch (error) {
    if (pinnedLoad === load) pinnedLoad = undefined;
    throw error;
  }
  return leasePinnedFont(resident, assertLive);
}

function leasePinnedFont(resident: PinnedFace, assertLive: () => void): FontLease {
  // A canceled acquisition may warm the immutable face, never register it or
  // acquire ownership after the view has retired.
  assertLive();
  if (resident.owners === 0) document.fonts.add(resident.face);
  resident.owners++;
  let released = false;
  return {
    coverage: resident.coverage,
    release() {
      if (released) return;
      released = true;
      if (--resident.owners === 0) document.fonts.delete(resident.face);
    },
  };
}
const fail = (code: string): never => {
  throw Error(code);
};
const maximumColdLoads = 2;
let coldLoads = 0;
let peakColdLoads = 0;
/** One retiring load and one replacement per renderer document. A logical
 * close cannot cancel browser IO/hash/decode, so only settlement returns credit.
 * Ready views do not consume credit. No queue retains additional payloads. */
function acquireColdLoad() {
  if (coldLoads >= maximumColdLoads) fail('NATIVE_UI_RESOURCE_BUSY');
  coldLoads++;
  peakColdLoads = Math.max(peakColdLoads, coldLoads);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    coldLoads--;
  };
}
const sameImage = (a: NativeUiImageResourceV2, b: NativeUiImageResourceV2) =>
  a.id === b.id &&
  a.sha256 === b.sha256 &&
  a.width === b.width &&
  a.height === b.height &&
  a.encodedBytes === b.encodedBytes &&
  a.decodedBytes === b.decodedBytes;

/** One cold decode lane per view. Hash-identified images share residency, while
 * every semantic alias is independently read and checked. No font fallback. */
export class NativeUiPresentationResourcesV2 {
  readonly #view: NativeUiViewSummaryV2;
  readonly #read: Read;
  readonly #verifyFont: VerifyFont | undefined;
  #fontVerifications = 0;
  readonly #payloadOwnership: 'borrowed' | 'transferred';
  #releasedPayloadBytes = 0;
  readonly #family = pinnedFamily;
  #font: FontLease | undefined;
  #coverage: NativeUiFontCoverageV2 | undefined;
  #images = new Map<string, ImageBitmap>();
  #decoded = new Map<string, ImageBitmap>();
  #bytes = 0;
  #reserved = 0;
  #peaks = {
    residentBytes: 0,
    reservedBytes: 0,
    chargedBytes: 0,
    entries: 0,
    decodeLanes: 0,
  };
  #decodes = 0;
  #started = false;
  #ready = false;
  #closed = false;
  constructor(
    view: NativeUiViewSummaryV2,
    read: Read,
    payloadOwnership: 'borrowed' | 'transferred' = 'borrowed',
    verifyFont?: VerifyFont,
  ) {
    this.#view = view;
    this.#read = read;
    this.#verifyFont = verifyFont;
    this.#payloadOwnership = payloadOwnership;
  }
  get projectFonts() {return this.#view.presentation==='native-ui-project-paint/1';}
  get work() {
    return {
      closed: this.#closed,
      ready: this.#ready,
      images: this.#decoded.size,
      decodedBytes: this.#bytes,
      decodes: this.#decodes,
      fontRegistered: !!this.#font,
      releasedPayloadBytes: this.#releasedPayloadBytes,
      fontVerifications: this.#fontVerifications,
      sharedFont: {
        entries: pinnedFace ? 1 : 0,
        pendingLoads: pinnedLoad && !pinnedFace ? 1 : 0,
        realizations: fontRealizations,
        encodedBytes: pinnedLoad ? NATIVE_UI_FONT_V2.bytes : 0,
        registeredOwners: pinnedFace?.owners ?? 0,
      },
    };
  }
  get family() {
    this.#assertReady();
    return this.#family;
  }
  /** Shared unresolved-load count; not decoded bytes or physical residency. */
  get coldLoadCapacity() {
    return {
      version: 'native-ui-cold-load-capacity/1' as const,
      limits: { loads: maximumColdLoads },
      current: { loads: coldLoads },
      peaks: { loads: peakColdLoads },
    };
  }
  /** Logical decoded-image charge; excludes encoded IO and browser temporaries.
   * Pending decoding retains its reservation after logical disposal. */
  get capacity() {
    return {
      version: 'native-ui-image-capacity/1' as const,
      limits: { bytes: 268435456, entries: 1024, decodeLanes: 1 },
      current: {
        residentBytes: this.#bytes,
        reservedBytes: this.#reserved,
        entries: this.#decoded.size,
        decodeLanes: Number(this.#reserved > 0),
      },
      peaks: { ...this.#peaks },
    };
  }
  get coverage() {
    this.#assertReady();
    return this.#coverage!;
  }
  image(id: string) {
    this.#assertReady();
    return this.#images.get(id) ?? fail('NATIVE_UI_IMAGE_RESOURCE');
  }
  #assertLive() {
    if (this.#closed) fail('NATIVE_UI_VIEW_CLOSED');
  }
  #assertReady() {
    this.#assertLive();
    if (!this.#ready) fail('NATIVE_UI_RESOURCE_NOT_READY');
  }
  #releasePayload(resource: NativeUiPresentationResourceV2) {
    // Only the ordinary IPC composition transfers exclusive backing stores.
    // Borrowed providers retain their bytes, including aliases and test data.
    if (
      this.#payloadOwnership !== 'transferred' ||
      !(resource?.bytes instanceof Uint8Array) ||
      !(resource.bytes.buffer instanceof ArrayBuffer)
    )
      return;
    const buffer = resource.bytes.buffer;
    if (buffer.byteLength) {
      const bytes = buffer.byteLength;
      buffer.transfer(0);
      this.#releasedPayloadBytes += bytes;
    }
  }
  async #payload(id: string, hash: string, expected: number) {
    this.#assertLive();
    const resource = await this.#read(id);
    try {
      this.#assertLive();
      if (
        resource.token !== this.#view.token ||
        resource.metadata.id !== id ||
        resource.metadata.sha256 !== hash ||
        !(resource.bytes instanceof Uint8Array) ||
        !(resource.bytes.buffer instanceof ArrayBuffer) ||
        resource.bytes.byteLength !== expected ||
        expected > 25 * 1024 * 1024
      )
        return fail('NATIVE_UI_RESOURCE_INVALID');
      const digest = await crypto.subtle.digest('SHA-256', resource.bytes);
      this.#assertLive();
      const actual = Array.from(new Uint8Array(digest), (byte) =>
        byte.toString(16).padStart(2, '0'),
      ).join('');
      if (actual !== hash) return fail('NATIVE_UI_RESOURCE_CHANGED');
      return resource;
    } catch (error) {
      this.#releasePayload(resource);
      throw error;
    }
  }
  async load() {
    this.#assertLive();
    if (this.#started) fail('NATIVE_UI_RESOURCE_STATE');
    this.#started = true;
    let releaseColdLoad: (() => void) | undefined;
    try {
      releaseColdLoad = acquireColdLoad();
      const font = this.#view.font;
      if(this.projectFonts && (font!==null || !this.#view.projectFont))fail('NATIVE_UI_FONT_INVALID');
      if(!this.projectFonts) {
      if(!font)throw Error('NATIVE_UI_FONT_CHANGED');
      if (
        !font || font.id !== NATIVE_UI_FONT_V2.id ||
        font.sha256 !== NATIVE_UI_FONT_V2.sha256 ||
        font.bytes !== NATIVE_UI_FONT_V2.bytes ||
        font.weight !== NATIVE_UI_FONT_V2.weight
      )
        fail('NATIVE_UI_FONT_CHANGED');
      const resident = pinnedFace;
      if (resident && this.#verifyFont) {
        const verified = await this.#verifyFont(font.id);
        this.#assertLive();
        if (!verified || verified.version !== 'native-ui-font-verification/1' ||
            verified.token !== this.#view.token || verified.kind !== 'font' ||
            verified.mime !== 'font/ttf' || Object.keys(verified).length !== 5 ||
            !verified.metadata || Object.keys(verified.metadata).length !== 4 ||
            verified.metadata.id !== font.id || verified.metadata.sha256 !== font.sha256 ||
            verified.metadata.bytes !== font.bytes || verified.metadata.weight !== font.weight)
          fail('NATIVE_UI_FONT_VERIFICATION_INVALID');
        this.#font = leasePinnedFont(resident, () => this.#assertLive());
        this.#fontVerifications++;
      } else {
        const payload = await this.#payload(font.id, font.sha256, font.bytes);
        try {
          if (payload.kind !== 'font' || payload.mime !== 'font/ttf' ||
              payload.metadata.weight !== font.weight)
            fail('NATIVE_UI_FONT_INVALID');
          this.#font = await acquirePinnedFont(payload.bytes, () => this.#assertLive());
        } finally {
          // Neither cmap nor the loaded face needs the encoded IPC allocation.
          this.#releasePayload(payload);
        }
      }
      // Disposal can run between the lease promise resolving and this await
      // resuming. Catch cleanup below must release even that just-acquired lease.
      this.#assertLive();
      this.#coverage = this.#font.coverage;
      }
      if (this.#view.images.length > 1024) fail('NATIVE_UI_IMAGE_CAPACITY');
      for (const image of this.#view.images) {
        if (
          this.#images.has(image.id) ||
          !/^[a-f0-9]{64}$/u.test(image.sha256) ||
          !Number.isSafeInteger(image.width) ||
          image.width < 1 ||
          image.width > 8192 ||
          !Number.isSafeInteger(image.height) ||
          image.height < 1 ||
          image.height > 8192 ||
          !Number.isSafeInteger(image.encodedBytes) ||
          image.encodedBytes < 8 ||
          image.encodedBytes > 26214400 ||
          image.decodedBytes !== image.width * image.height * 4 ||
          image.decodedBytes > 67108864
        )
          fail('NATIVE_UI_IMAGE_CAPACITY');
        const resource = await this.#payload(
          image.id,
          image.sha256,
          image.encodedBytes,
        );
        try {
          if (
            resource.kind !== 'image' ||
            !sameImage(resource.metadata, image) ||
            (resource.mime !== 'image/png' && resource.mime !== 'image/jpeg')
          )
            fail('NATIVE_UI_IMAGE_RESOURCE');
          const key = image.sha256 + ':' + resource.mime;
          let bitmap = this.#decoded.get(key);
          if (!bitmap) {
            if (this.#bytes + image.decodedBytes > 268435456)
              fail('NATIVE_UI_IMAGE_CAPACITY');
            this.#reserved = image.decodedBytes;
            this.#peaks.reservedBytes = Math.max(
              this.#peaks.reservedBytes,
              this.#reserved,
            );
            this.#peaks.chargedBytes = Math.max(
              this.#peaks.chargedBytes,
              this.#bytes + this.#reserved,
            );
            this.#peaks.decodeLanes = 1;
            try {
              bitmap = await createImageBitmap(
                new Blob([resource.bytes], { type: resource.mime }),
                {
                  imageOrientation: 'none',
                  // Preserve straight encoded RGB for sRGB GPU sampling. WebGL
                  // cannot undo ImageBitmap's premultiplication at upload time.
                  // Canvas2D also accepts this representation and composites it normally.
                  premultiplyAlpha: 'none',
                  colorSpaceConversion: 'none',
                },
              );
              if (
                this.#closed ||
                bitmap.width !== image.width ||
                bitmap.height !== image.height
              ) {
                bitmap.close();
                this.#assertLive();
                fail('NATIVE_UI_IMAGE_DIMENSIONS');
              }
              this.#decoded.set(key, bitmap);
              this.#bytes += image.decodedBytes;
              this.#peaks.residentBytes = Math.max(
                this.#peaks.residentBytes,
                this.#bytes,
              );
              this.#peaks.entries = Math.max(
                this.#peaks.entries,
                this.#decoded.size,
              );
              this.#decodes++;
            } finally {
              this.#reserved = 0;
            }
          }
          this.#images.set(image.id, bitmap);
        } finally {
          this.#releasePayload(resource);
        }
      }
      this.#ready = true;
    } catch (error) {
      this.dispose();
      throw error;
    } finally {
      releaseColdLoad?.();
    }
  }
  dispose() {
    this.#closed = true;
    this.#ready = false;
    this.#font?.release();
    this.#font = undefined;
    this.#coverage = undefined;
    for (const image of this.#decoded.values()) image.close();
    this.#decoded.clear();
    this.#images.clear();
    this.#bytes = 0;
  }
}
