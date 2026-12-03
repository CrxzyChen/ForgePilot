import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { EngineViewport } from '../../studio/electron/renderer/EngineViewport.tsx';
import type { RuntimeRenderSnapshot } from '../../studio/contracts/runtime-session-protocol.ts';

const check = (ok: unknown, message: string) => { if (!ok) throw Error(message); };
// This component fixture supplies only the empty authoring watcher. Any actual
// host resource request is outside this provided-image scenario and must fail.
let externalSubscriptions = 0;
Object.assign(window, { aiGameStudio: { workspace: new Proxy({
  onExternalChange: () => { externalSubscriptions++; return () => { externalSubscriptions--; }; },
}, { get(target, key) { if (key === 'onExternalChange') return target.onExternalChange; throw Error('Unexpected host request: ' + String(key)); } }) } });
const frames = () => new Promise<void>((resolve, reject) => {
  const timer = setTimeout(() => reject(Error('RAF_TIMEOUT:' + document.visibilityState)), 3000);
  requestAnimationFrame(() => requestAnimationFrame(() => { clearTimeout(timer); resolve(); }));
});
async function until(test: () => boolean) { for (let i = 0; i < 200; i++) { if (test()) return; await frames(); } throw Error('Probe condition timed out'); }
const rows: { image: HTMLImageElement; assigned: number }[] = [];
const OriginalImage = window.Image;
let prototype: object | null = HTMLImageElement.prototype;
let loadDescriptor: PropertyDescriptor | undefined;
while (prototype && !loadDescriptor) { loadDescriptor = Object.getOwnPropertyDescriptor(prototype, 'onload'); prototype = Object.getPrototypeOf(prototype); }
// oxlint-disable-next-line typescript/unbound-method -- Only checking descriptor existence; invocation uses call below.
check(loadDescriptor?.get && loadDescriptor?.set, 'Native onload descriptor unavailable');
window.Image = class extends OriginalImage {
  constructor(...args: ConstructorParameters<typeof Image>) {
    super(...args);
    const row = { image: this, assigned: 0 }; rows.push(row);
    Object.defineProperty(this, 'onload', {
      configurable: true,
      get() { return loadDescriptor!.get!.call(this); },
      set(value) { if (value) row.assigned++; loadDescriptor!.set!.call(this, value); },
    });
  }
};
let draws = 0;
// oxlint-disable-next-line typescript/unbound-method -- Instrumented method is invoked with its original context.
const fill = CanvasRenderingContext2D.prototype.fillRect;
CanvasRenderingContext2D.prototype.fillRect = function (...args) {
  if (this.canvas instanceof HTMLCanvasElement && this.canvas.classList.contains('engine-viewport-overlay')) draws++;
  return fill.apply(this, args);
};
function source(color: string) {
  const c = document.createElement('canvas'); c.width = c.height = 2;
  const context = c.getContext('2d')!; context.fillStyle = color; context.fillRect(0, 0, 2, 2);
  return c.toDataURL();
}
const red = source('#ff0000'), blue = source('#0000ff');
const container = document.getElementById('root')!;
const root = createRoot(container);
const payload = {
  activeSceneId: 'scene:probe', cameras: [], lights: [], resources: [],
  drawables: [{ id: 'drawable:probe', objectId: 'object:probe', space: 'ui', primitive: 'ui-image', visible: true,
    layer: 0, transform2d: { position: [640, 360], rotation: 0, scale: [1, 1] }, size: [200, 100],
    asset: { id: 'image:probe', projectPath: 'probe.png' } }],
};
function freeze(value: unknown): void {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
}
freeze(payload);
let targetFilters = 0;
let allDrawableFilters = 0;
const targetCallsites: Record<string, number> = {};
// oxlint-disable-next-line typescript/unbound-method -- Invoked with the original receiver.
const filter = Array.prototype.filter;
Object.defineProperty(Array.prototype, 'filter', { configurable: true, writable: true,
  value: function(this: unknown[], ...args: unknown[]) {
    if (this === payload.drawables) {
      allDrawableFilters++;
      const caller = new Error().stack?.split('\n')[2] ?? '';
      targetCallsites[caller] = (targetCallsites[caller] ?? 0) + 1;
      if (/ at (?:EngineViewport|computeViewportResourceTargets) \(/.test(caller)) targetFilters++;
    }
    return Reflect.apply(filter, this, args);
  },
});
let sources: Readonly<Record<string, string>> = { 'probe.png': red };
let projectRoot: string | undefined;
let mode: 'scene' | 'game' = 'game';
const inputs: { tick: number; action: string; value: number; source: string }[] = [];
const refreshes: number[] = [];
const picks: { tick: number; id: string | null; additive: boolean }[] = [];
let clickAssignments = 0;
const clickDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'onclick')!;
check(clickDescriptor?.set && !Object.hasOwn(HTMLCanvasElement.prototype, 'onclick'), 'Native canvas click descriptor');
Object.defineProperty(HTMLCanvasElement.prototype, 'onclick', { configurable: true,
  // oxlint-disable-next-line typescript/unbound-method -- Reflect.apply preserves the native descriptor receiver.
  get() { return Reflect.apply(clickDescriptor.get!, this, []); },
  // oxlint-disable-next-line typescript/unbound-method -- Reflect.apply preserves the native descriptor receiver.
  set(value) { if (this.classList.contains('engine-viewport-overlay')) clickAssignments++; Reflect.apply(clickDescriptor.set!, this, [value]); },
});
const click = (x: number, y: number, additive = false) => {
  const canvas = document.querySelector<HTMLCanvasElement>('.engine-viewport-overlay')!;
  const r = canvas.getBoundingClientRect();
  canvas.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: r.left + x, clientY: r.top + y, ctrlKey: additive }));
  check(document.activeElement === canvas, 'Click focuses canvas');
};
const render = (tick: number) => flushSync(() => root.render(<EngineViewport mode={mode} onInput={input => inputs.push({ tick, ...input })} onPick={(id, additive) => picks.push({ tick, id, additive })}
  snapshot={{ protocolVersion: '3.0.0-preview.1', kind: 'render.snapshot', sessionId: 'session:probe', generation: 1, sequence: tick, tick, payload } as unknown as RuntimeRenderSnapshot}
  projectRoot={projectRoot} assetSources={sources} onRefreshResources={() => { refreshes.push(tick); }} />));
const pixel = () => {
  const c = document.querySelector<HTMLCanvasElement>('.engine-viewport-overlay');
  if (!c?.width || !c.height) return [];
  return [...c.getContext('2d')!.getImageData(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1).data];
};
const colored = (rgb: number[]) => pixel().join(',') === [...rgb, 255].join(',');
const retired = (image: HTMLImageElement) => !image.getAttribute('src') && image.onload === null && image.onerror === null;
let latestCallback: ((this: GlobalEventHandlers, ev: Event) => unknown) | null;
let latestImage: HTMLImageElement;

Object.assign(window, {
  async probe() {
    console.log('probe:mount');
    render(0); await until(() => colored([255, 0, 0])); await frames();
    check(rows.length === 1, 'One initial decoder');
    const first = rows[0]!, firstCallback = first.image.onload, startAssignments = first.assigned, startTargetFilters = targetFilters, startAllFilters = allDrawableFilters;
    const initialContentRenders = Number(Reflect.get(globalThis, '__viewportContentRenders'));
    const initialClickAssignments = clickAssignments;
    for (let tick = 1; tick <= 600; tick++) {
      render(tick); await frames();
      check(document.querySelector<HTMLElement>('.engine-viewport-webgl')?.dataset.renderTick === String(tick), 'Every latest committed frame is presented: ' + tick);
      if (tick % 100 === 0) console.log('probe:tick:' + tick);
    }
    check(rows.length === 1 && colored([255, 0, 0]), 'Unchanged source keeps decoder and red pixels');
    const repeatedContentRenders = Number(Reflect.get(globalThis, '__viewportContentRenders')) - initialContentRenders;
    const repeatedClickAssignments = clickAssignments - initialClickAssignments;
    click(640, 360); check(inputs.at(-1)?.tick === 600 && inputs.at(-1)?.action === 'pointer:Mouse0', 'Latest game receiver');
    const canvas = document.querySelector<HTMLCanvasElement>('.engine-viewport-overlay')!;
    canvas.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, code: 'KeyW' }));
    check(inputs.at(-1)?.tick === 600 && inputs.at(-1)?.value === 1 && inputs.at(-1)?.action === 'keyboard:KeyW', 'Latest keyboard receiver');
    mode = 'scene'; render(700); await frames(); click(640, 360, true);
    check(inputs.at(-1)?.tick === 600 && inputs.at(-1)?.value === 0 && inputs.at(-1)?.action === 'keyboard:KeyW', 'Mode change releases held key to old committed receiver');
    check(picks.at(-1)?.tick === 700 && picks.at(-1)?.id === 'object:probe' && picks.at(-1)?.additive, 'Latest scene receiver and additive hit');
    click(5, 5); check(picks.at(-1)?.id === null && !picks.at(-1)?.additive, 'Empty scene pick');
    mode = 'game'; render(600); await frames(); click(5, 5);
    check(inputs.at(-1)?.tick === 600 && inputs.at(-1)?.action === 'pointer:Mouse0', 'Game restoration');
    const repeatedAssignments = first.assigned - startAssignments;
    const repeatedTargetFilters = targetFilters - startTargetFilters;
    const lastCallback = first.image.onload;
    let before = draws; lastCallback!.call(first.image, new Event('load')); await frames();
    check(draws > before && document.querySelector<HTMLElement>('.engine-viewport-webgl')?.dataset.renderTick === '600', 'Image callback draws latest snapshot');
    sources = { 'probe.png': blue }; render(601); await until(() => colored([0, 0, 255])); await frames();
    check(rows.length === 2 && retired(first.image), 'Source replacement retires old decoder');
    before = draws; lastCallback!.call(first.image, new Event('load')); await frames(); check(draws === before, 'Retired source cannot redraw');
    const second = rows[1]!.image;
    container.style.display = 'none'; await until(() => retired(second));
    container.style.display = ''; await until(() => colored([0, 0, 255]));
    check(rows.length === 3, 'Visibility restoration recreates exactly one decoder');
    sources = { 'probe.png': 'data:image/png;base64,broken' }; render(602);
    await until(() => rows.length === 4 && rows[3]!.image.complete && rows[3]!.image.naturalWidth === 0);
    const failed = rows[3]!.image, count = rows.length;
    document.querySelector<HTMLButtonElement>('button[title="刷新模型资源"]')!.click();
    check(refreshes.at(-1) === 602, 'Latest refresh receiver');
    await until(() => rows.length === count + 1);
    check(retired(failed), 'Explicit retry retires failed decoder');
    sources = { 'probe.png': blue }; render(603); await until(() => colored([0, 0, 255])); await frames();
    for (const project of ['fixture:project-a', 'fixture:project-b']) {
      const previous = rows.at(-1)!.image, callback = previous.onload, count = rows.length;
      projectRoot = project; render(604);
      await until(() => rows.length === count + 1 && retired(previous) && colored([0, 0, 255])); await frames();
      before = draws; callback!.call(previous, new Event('load')); await frames();
      check(draws === before, 'Previous project callback cannot redraw');
    }
    latestImage = rows.at(-1)!.image; latestCallback = latestImage.onload;
    return { functional: 'PASS', snapshots: 600, presentedTicks: 600, refreshes, repeatedContentRenders, repeatedClickAssignments, inputs, picks, repeatedAssignments, repeatedTargetFilters, allRepeatedFilters: allDrawableFilters - startAllFilters, targetCallsites,
      sameCallbackAcrossSnapshots: firstCallback === lastCallback, decoders: rows.length, pixel: pixel(), draws, dpi: devicePixelRatio };
  },
  async retire() {
    flushSync(() => root.unmount()); await frames();
    check(rows.every(row => retired(row.image)), 'Unmount releases every decoder');
    check(externalSubscriptions === 0, 'Unmount releases authoring watcher');
    const before = draws; latestCallback!.call(latestImage, new Event('load')); await frames();
    check(draws === before, 'Unmounted callback cannot draw');
    delete (HTMLCanvasElement.prototype as unknown as Record<string, unknown>).onclick;
    check(!Object.hasOwn(HTMLCanvasElement.prototype, 'onclick'), 'Click observer restored');
    return { retired: rows.length, staleDraws: draws - before };
  },
});
