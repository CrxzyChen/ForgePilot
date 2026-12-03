import {NativeUiProjectGlyphs} from './native-ui-project-glyphs.ts';
import type {
  NativeUiNodeV2,
  NativeUiPublicationV2,
  NativeUiPaintState,
} from '../../contracts/native-ui-publication-v2.ts';
import type { NativeUiPublicationReceiverV2 } from '../../presentation/native-ui-publication-v2.ts';
import {
  NativeUiGlyphCacheV2,
  type NativeUiTextRunV2,
} from './native-ui-glyph-cache-v2.ts';
import type { NativeUiPresentationResourcesV2 } from './native-ui-resources-v2.ts';
import { resolveNativeUiTextV2 } from '../../resource-validation/native-ui-font-v2.ts';
import { NATIVE_UI_FONT_V2 } from '../../contracts/native-ui-resources-v2.ts';
import { acquireNativeUiCanvasV2, releaseNativeUiCanvasV2 } from './native-ui-canvas-pool-v2.ts';
import { nativeUiPaintColors, nativeUiCssColor } from '../../presentation/native-ui-paint.ts';
import { NativeUiCompositorV2 } from './native-ui-compositor-v2.ts';

type Paint = {
  element: HTMLDivElement;
  inner: HTMLDivElement;
  node: NativeUiNodeV2;
  canvas?: HTMLCanvasElement;
  chargedBytes?: number;
  run?: NativeUiTextRunV2;
};
const PAINT_BYTES_LIMIT = 256 * 1024 * 1024;

const sameRect = (a: NativeUiNodeV2['bounds'], b: NativeUiNodeV2['bounds']) =>
  a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

/** Geometry and membership come only from native publications. Each changed
 * leaf owns at most two paint buffers: live and detached staging. Prepare every
 * changed leaf before committing any live DOM; failures never publish half a frame.
 * Unchanged leaves retain their paint and glyph leases. */
export class NativeUiSurfaceV2 {
  readonly #root: HTMLElement;
  readonly #resources: NativeUiPresentationResourcesV2;
  readonly #glyphs: NativeUiGlyphCacheV2 | NativeUiProjectGlyphs;
  #paint = new Map<string, Paint>();
  #spares = new Map<string, Paint>();
  // Visible copies keep their DOM identity. Paint buffers remain separate so
  // a failed copy can restore the untouched last committed pixels.
  #presenters = new Map<string, Paint>();
  #created = 0;
  #reused = 0;
  #focus: string | null = null;
  #pressed: string | null = null;
  #built = 0;
  #dpi = window.devicePixelRatio;
  #generation = 0;
  #paintBytes = 0;
  #peakPaintBytes = 0;
  readonly #compositor: NativeUiCompositorV2 | undefined;
  constructor(root: HTMLElement, resources: NativeUiPresentationResourcesV2, linearPreviewFailed?: (error: Error) => void) {
    this.#root = root;
    this.#resources = resources;
    this.#glyphs = resources.projectFonts ? new NativeUiProjectGlyphs() : new NativeUiGlyphCacheV2(
      resources.family,
      resources.coverage,
    );
    if (linearPreviewFailed) {
      this.#compositor = new NativeUiCompositorV2(root, () => PAINT_BYTES_LIMIT - this.#paintBytes, linearPreviewFailed,
        bytes => { this.#peakPaintBytes = Math.max(this.#peakPaintBytes, this.#paintBytes + bytes); });
      root.dataset.uiComposite = 'linear';
    }
  }
  get work() {
    return {
      nodes: this.#paint.size,
      built: this.#built,
      spareNodes: this.#spares.size,
      created: this.#created,
      reused: this.#reused,
      dpi: this.#dpi,
      glyphs: this.#glyphs.work,
      composite: this.#compositor?.work,
    };
  }
  get capacity() {
    return this.#glyphs.capacity;
  }
  /** Requested RGBA payload only; browser, compositor and driver storage differ. */
  get paintCapacity() {
    return { version: 'native-ui-paint-capacity/1' as const,
      limits: { bytes: PAINT_BYTES_LIMIT }, current: { bytes: this.#paintBytes + (this.#compositor?.capacity.bytes ?? 0) },
      peaks: { bytes: this.#peakPaintBytes } };
  }
  #charge(paint: Paint) {
    const bytes = paint.canvas!.width * paint.canvas!.height * 4;
    this.#paintBytes += bytes - (paint.chargedBytes ?? 0);
    paint.chargedBytes = bytes;
    this.#peakPaintBytes = Math.max(this.#peakPaintBytes, this.#paintBytes + (this.#compositor?.capacity.bytes ?? 0));
  }
  #resize(paint: Paint, width: number, height: number) {
    const canvas = paint.canvas!;
    if (canvas.width === width && canvas.height === height) return;
    const set = (key: 'width' | 'height', value: number) => {
      try { canvas[key] = value; } finally { this.#charge(paint); }
    };
    // Shrink first: intermediate dimensions never exceed old or target area.
    if (width > canvas.width) { set('height', height); set('width', width); }
    else { set('width', width); set('height', height); }
  }
  #release(paint: Paint, reusable = true) {
    paint.run?.release();
    if (paint.canvas) {
      this.#resize(paint, 0, 0);
      releaseNativeUiCanvasV2(paint.canvas, reusable);
      paint.canvas = undefined;
    }
    paint.element.remove();
  }
  #canvas(paint: Paint, width: number, height: number) {
    const target = width * height * 4;
    if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1 ||
        !Number.isSafeInteger(target) || target > PAINT_BYTES_LIMIT)
      throw Error('NATIVE_UI_PAINT_CAPACITY');
    const old = paint.chargedBytes ?? 0;
    // Newly created canvases start at300x150, even when the final paint is tiny.
    const growth = Math.max(old, target, paint.canvas ? 0 : 300 * 150 * 4) - old;
    const used = () => this.#paintBytes + (this.#compositor?.capacity.bytes ?? 0);
    if (used() + growth > PAINT_BYTES_LIMIT) {
      // Only detached, unleased spares can be evicted. Never touch the live frame.
      for (const [id, spare] of this.#spares) {
        this.#release(spare); this.#spares.delete(id);
        if (used() + growth <= PAINT_BYTES_LIMIT) break;
      }
    }
    if (used() + growth > PAINT_BYTES_LIMIT) throw Error('NATIVE_UI_PAINT_CAPACITY');
    if (!paint.canvas) {
      paint.canvas = acquireNativeUiCanvasV2(this.#root.ownerDocument);
      this.#charge(paint);
    }
    this.#resize(paint, width, height);
    return paint.canvas;
  }
  #build(node: NativeUiNodeV2, spare?: Paint, state?: NativeUiPaintState, focus: string | null = null): Paint {
    const previous = spare?.node;
    const element = spare?.element ?? document.createElement('div');
    const inner = spare?.inner ?? document.createElement('div');
    const paint: Paint = spare ?? { element, inner, node };
    if (spare) this.#reused++;
    else {
      this.#created++;
      element.className = 'native-ui2-node';
      element.dataset.uiId = node.id;
      inner.className = `native-ui2-fill native-ui2-${node.kind}`;
      element.appendChild(inner);
    }
    if (!previous || previous.kind !== node.kind) {
      element.setAttribute('role', node.kind === 'button' ? 'button' : 'presentation');
      inner.className = `native-ui2-fill native-ui2-${node.kind}`;
    }
    if (!previous || previous.text !== node.text)
      element.setAttribute('aria-label', node.text);
    if (!previous || previous.enabled !== node.enabled)
      element.setAttribute('aria-disabled', String(!node.enabled));
    element.removeAttribute('data-ui-focused');
    const bounds = node.bounds, clip = node.clipped;
    const colors = state ? nativeUiPaintColors(node, state, focus) : undefined;
    if (colors) element.style.opacity = '1';
    if (colors && !this.#compositor) {
      // Match native paint semantics; a disabled style is not a whole-node fade.
      const fills = node.kind === 'panel' || node.kind === 'button';
      const width = Math.min(node.style?.border_width ?? 0, Math.max(0, bounds.width / 2), Math.max(0, bounds.height / 2));
      inner.style.background = fills ? nativeUiCssColor(colors.background) : 'transparent';
      inner.style.border = 'none';
      inner.style.outline = 'none';
      inner.style.boxShadow = width > 0 ? `inset 0 0 0 ${width}px ${nativeUiCssColor(colors.border)}` : 'none';
    }
    if (!previous || !sameRect(previous.clipped, clip))
      Object.assign(element.style, {
        left: clip.x + 'px', top: clip.y + 'px',
        width: clip.width + 'px', height: clip.height + 'px',
      });
    if (!previous || previous.visible !== node.visible)
      element.style.display = node.visible ? '' : 'none';
    if (!previous || !sameRect(previous.bounds, bounds) || !sameRect(previous.clipped, clip))
      Object.assign(inner.style, {
        left: bounds.x - clip.x + 'px', top: bounds.y - clip.y + 'px',
        width: bounds.width + 'px', height: bounds.height + 'px',
      });
    try {
      if (node.visible && clip.width > 0 && clip.height > 0 &&
          ((!this.#compositor && node.image) || (node.text_style && node.text))) {
        const width = Math.ceil(clip.width * this.#dpi);
        const height = Math.ceil(clip.height * this.#dpi);
        const canvas = this.#canvas(paint, width, height);
        canvas.className = 'native-ui2-pixels';
        canvas.style.width = clip.width + 'px';
        canvas.style.height = clip.height + 'px';
        const context = canvas.getContext('2d');
        if (!context) throw Error('NATIVE_UI_PAINT_UNAVAILABLE');
        // A spare keeps its storage but none of its old pixels/compositing state.
        context.setTransform(1, 0, 0, 1, 0, 0);
        context.globalCompositeOperation = 'source-over';
        context.globalAlpha = 1;
        context.clearRect(0, 0, canvas.width, canvas.height);
        if (node.image) {
          if (state && !node.enabled) context.globalAlpha = .5;
          const bitmap = this.#resources.image(node.image.resource);
          const scale = Math.min(
            bounds.width / bitmap.width,
            bounds.height / bitmap.height,
          );
          const w =
            node.image.fit === 'contain' ? bitmap.width * scale : bounds.width;
          const h =
            node.image.fit === 'contain'
              ? bitmap.height * scale
              : bounds.height;
          context.drawImage(
            bitmap,
            (bounds.x - clip.x + (bounds.width - w) / 2) * this.#dpi,
            (bounds.y - clip.y + (bounds.height - h) / 2) * this.#dpi,
            w * this.#dpi,
            h * this.#dpi,
          );
          context.globalAlpha = 1;
        }
        if (node.text_style && node.text) {
          // The host already admitted the document's missing-glyph policy.
          // Publications and accessibility retain source text; only paint uses
          // replacement scalars. Reject-policy text never reaches this boundary.
          if(this.#glyphs instanceof NativeUiProjectGlyphs)paint.run=this.#glyphs.prepare(node.id);
          else {
          const displayText = node.text_layout?.text ?? resolveNativeUiTextV2(
            this.#resources.coverage,
            { face: NATIVE_UI_FONT_V2.id, missingFace: 'reject', missingGlyph: 'replacement' },
            node.id,
            node.text,
          ).displayText;
          paint.run = this.#glyphs.prepare(
            displayText,
            node.text_style,
            this.#dpi,
            this.#generation,
            !!node.text_layout,
          );
          }
          const align = node.text_style.align;
          const padding = state ? node.style?.padding ?? [0, 0, 0, 0] : [0, 0, 0, 0];
          const textWidth = Math.max(0, bounds.width - padding[1]! - padding[3]!);
          const textHeight = Math.max(0, bounds.height - padding[0]! - padding[2]!);
          context.save();
          if (state && node.style) {
            context.beginPath();
            context.rect((bounds.x - clip.x + padding[3]!) * this.#dpi,
              (bounds.y - clip.y + padding[0]!) * this.#dpi, textWidth * this.#dpi, textHeight * this.#dpi);
            context.clip();
          }
          const origin =
            bounds.x -
            clip.x + padding[3]! +
            (align === 'center'
              ? textWidth / 2
              : align === 'right'
                ? textWidth
                : 0);
          for (const row of paint.run.glyphs) {
            if(this.#glyphs instanceof NativeUiProjectGlyphs)context.drawImage(row.glyph.canvas,(origin+row.x)*this.#dpi,(bounds.y-clip.y+padding[0]!+row.y)*this.#dpi,row.glyph.canvas.width*this.#dpi/2,row.glyph.canvas.height*this.#dpi/2);
            else context.drawImage(
              row.glyph.canvas,
              (origin + row.x) * this.#dpi,
              (bounds.y - clip.y + padding[0]! + row.y) * this.#dpi,
            );
          }
          // Glyph cache stores white coverage; the surface owns project color.
          context.globalCompositeOperation = 'source-in';
          context.fillStyle = colors ? nativeUiCssColor(colors.text) : getComputedStyle(this.#root)
            .getPropertyValue('--native-ui2-text')
            .trim();
          context.fillRect(0, 0, canvas.width, canvas.height);
          context.restore();
        }
        if (canvas.parentElement !== element) element.appendChild(canvas);
      } else if (paint.canvas) {
        this.#resize(paint, 0, 0);
        paint.canvas.remove();
      }
      paint.node = node;
      return paint;
    } catch (error) {
      this.#release(paint, false);
      throw error;
    }
  }
  apply(
    publication: NativeUiPublicationV2,
    receiver: NativeUiPublicationReceiverV2,
    dpi = window.devicePixelRatio,
  ) {
    if(this.#glyphs instanceof NativeUiProjectGlyphs)this.#glyphs.accept(publication);
    const dpiChanged = dpi !== this.#dpi;
    if (dpiChanged) {
      this.#dpi = dpi;
      this.#generation++;
    }
    const updates = new Map((dpiChanged ? receiver.snapshot() : publication.updates).map(node => [node.id, node]));
    if (receiver.paint) {
      // State-only publications have no geometry delta. Touch at most four
      // additional leaves, using the last successfully painted state as prior.
      for (const id of [this.#focus, receiver.focus, this.#pressed, receiver.paint.pressed]) {
        if (id === null) continue;
        const node = receiver.node(id);
        if (node && (this.#focus !== receiver.focus || this.#pressed !== receiver.paint.pressed)) updates.set(id, node);
      }
    }
    const staged = new Map<string, Paint>();
    try {
      for (const node of updates.values()) {
        const spare = this.#spares.get(node.id);
        this.#spares.delete(node.id);
        staged.set(node.id, this.#build(node, spare, receiver.paint, receiver.focus));
      }
    } catch (error) {
      for (const paint of staged.values()) this.#release(paint, false);
      throw error;
    }
    const copied = new Map<string, Paint>();
    try {
      for (const [id, paint] of staged) {
        // Linear preview uploads detached paint once; DOM copies belong to the legacy view.
        if (this.#compositor) break;
        const prior = this.#paint.get(id);
        if (!prior?.canvas || !paint.canvas ||
            paint.canvas.parentElement !== paint.element || !prior.node.visible ||
            !sameRect(prior.node.clipped, paint.node.clipped) ||
            prior.canvas.width !== paint.canvas.width || prior.canvas.height !== paint.canvas.height)
          continue;
        let presenter = this.#presenters.get(id);
        if (!presenter) {
          const bytes = Math.max(paint.canvas.width * paint.canvas.height * 4, 300 * 150 * 4);
          if (this.#paintBytes + bytes > PAINT_BYTES_LIMIT) continue;
          presenter = {
            element: document.createElement('div'), inner: document.createElement('div'), node: paint.node,
          };
          // Register before allocation/copy so every failure releases its lease.
          copied.set(id, presenter);
          const canvas = this.#canvas(presenter, paint.canvas.width, paint.canvas.height);
          canvas.className = paint.canvas.className;
          canvas.style.cssText = paint.canvas.style.cssText;
        } else copied.set(id, presenter);
        const context = presenter.canvas!.getContext('2d');
        if (!context || context.isContextLost()) throw Error('NATIVE_UI_PAINT_UNAVAILABLE');
        context.setTransform(1, 0, 0, 1, 0, 0);
        context.globalCompositeOperation = 'copy';
        context.drawImage(paint.canvas, 0, 0);
      }
    } catch (error) {
      // No semantic DOM has committed yet. Restore with old canvas elements,
      // without relying on the drawing operation that just failed.
      for (const [id, presenter] of copied) {
        const prior = this.#paint.get(id)!;
        if (presenter.canvas?.parentElement === prior.element)
          presenter.canvas.replaceWith(prior.canvas!);
        this.#presenters.delete(id);
        this.#release(presenter, false);
      }
      for (const paint of staged.values()) this.#release(paint, false);
      throw error;
    }
    const removed = publication.reset
      ? [...this.#paint.keys()].filter((id) => !receiver.node(id))
      : publication.removed;
    const compose = this.#compositor && (staged.size || removed.length || publication.order !== null || dpiChanged);
    if (compose) {
      try {
        if (!receiver.paint) throw Error('NATIVE_UI_LINEAR_PAINT_REQUIRED');
        const leaves = new Map(this.#paint);
        for (const id of removed) leaves.delete(id);
        for (const [id, paint] of staged) leaves.set(id, paint);
        const rgba = getComputedStyle(this.#root).backgroundColor.match(/[\d.]+/gu)?.map(Number);
        if (!rgba || rgba.length < 3 || (rgba.length === 4 && rgba[3] !== 1))
          throw Error('NATIVE_UI_LINEAR_BACKDROP_REQUIRED');
        const backdrop = rgba.slice(0, 3).map(n => { const v = n / 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; });
        this.#compositor!.stage(leaves, receiver.order, new Set(staged.keys()), receiver.paint, receiver.focus,
          [this.#root.clientWidth, this.#root.clientHeight], this.#dpi, backdrop, id => this.#resources.image(id));
        this.#peakPaintBytes = Math.max(this.#peakPaintBytes, this.#paintBytes + this.#compositor!.capacity.bytes);
      } catch (error) {
        for (const paint of staged.values()) this.#release(paint, false);
        throw error;
      }
    }
    for (const id of removed) {
      const presenter = this.#presenters.get(id);
      if (presenter) this.#release(presenter);
      this.#presenters.delete(id);
      const paint = this.#paint.get(id);
      if (paint) this.#release(paint);
      this.#paint.delete(id);
      const spare = this.#spares.get(id);
      if (spare) this.#release(spare);
      this.#spares.delete(id);
    }
    for (const [id, paint] of staged) {
      const prior = this.#paint.get(id);
      if (prior) {
        // Keep semantic and fill nodes attached. Replacing the whole leaf makes
        // Chromium discard their layout/paint state even for a text-only delta.
        // All drawing has already succeeded in detached buffers above.
        for (const attribute of ['role', 'aria-label', 'aria-disabled']) {
          const value = paint.element.getAttribute(attribute)!;
          if (prior.element.getAttribute(attribute) !== value)
            prior.element.setAttribute(attribute, value);
        }
        if (prior.element.style.cssText !== paint.element.style.cssText)
          prior.element.style.cssText = paint.element.style.cssText;
        if (prior.inner.className !== paint.inner.className)
          prior.inner.className = paint.inner.className;
        if (prior.inner.style.cssText !== paint.inner.style.cssText)
          prior.inner.style.cssText = paint.inner.style.cssText;
        const canvasAttached = paint.canvas?.parentElement === paint.element;
        const presenter = copied.get(id);
        if (presenter) {
          if (prior.canvas?.parentElement === prior.element)
            paint.element.appendChild(prior.canvas);
          paint.canvas!.remove();
          if (presenter.canvas!.parentElement !== prior.element)
            prior.element.appendChild(presenter.canvas!);
          this.#presenters.set(id, presenter);
        } else {
          const previousPresenter = this.#presenters.get(id);
          if (previousPresenter) this.#release(previousPresenter);
          this.#presenters.delete(id);
          if (prior.canvas?.parentElement === prior.element)
            paint.element.appendChild(prior.canvas);
          if (canvasAttached) prior.element.appendChild(paint.canvas!);
        }
        [paint.element, prior.element] = [prior.element, paint.element];
        [paint.inner, prior.inner] = [prior.inner, paint.inner];
        // The detached shell was prepared for the new node, while its canvas
        // now holds the old pixels. Keep metadata aligned with that shell so
        // the next #build cannot skip a required attribute/geometry change.
        prior.node = paint.node;
        prior.run?.release();
        prior.run = undefined;
        // Old-DPI storage must be resized before reuse; retain the empty canvas.
        if (dpiChanged && prior.canvas) {
          this.#resize(prior, 0, 0);
        }
        this.#spares.set(id, prior);
      }
      this.#paint.set(id, paint);
      this.#built++;
    }
    if (publication.order !== null || dpiChanged)
      for (const id of receiver.order)
        this.#root.appendChild(this.#paint.get(id)!.element);
    if (this.#focus !== null)
      this.#paint.get(this.#focus)?.element.removeAttribute('data-ui-focused');
    this.#focus = receiver.focus;
    if (this.#pressed !== null) this.#paint.get(this.#pressed)?.element.removeAttribute('data-ui-pressed');
    this.#pressed = receiver.paint?.pressed ?? null;
    if (this.#pressed !== null) this.#paint.get(this.#pressed)?.element.setAttribute('data-ui-pressed', '');
    if (this.#focus !== null)
      this.#paint.get(this.#focus)?.element.setAttribute('data-ui-focused', '');
    if (compose) {
      this.#compositor!.present();
      if (this.#compositor!.canvas.parentElement !== this.#root)
        this.#root.insertBefore(this.#compositor!.canvas, this.#root.firstChild);
    }
  }
  dispose() {
    this.#compositor?.dispose();
    delete this.#root.dataset.uiComposite;
    for (const presenter of this.#presenters.values()) this.#release(presenter);
    this.#presenters.clear();
    for (const paint of this.#paint.values()) this.#release(paint);
    this.#paint.clear();
    for (const paint of this.#spares.values()) this.#release(paint);
    this.#spares.clear();
    this.#glyphs.dispose();
  }
}
