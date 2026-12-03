import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { WorkbenchBottomNavigation } from '../../studio/electron/renderer/WorkbenchBottomNavigation.tsx';
import type { StudioWorkspaceState } from '../../studio/workspace/workspace-types.ts';
type Panel = StudioWorkspaceState['bottomPanel'];
const root = createRoot(document.getElementById('root')!);
let selected: Panel = 'console', height = 32, problems = 0, generation = 1;
const actions: Array<{ generation: number; panel?: Panel; height?: number }> = [];
const select = (panel: Panel) => { selected = panel; actions.push({ generation, panel }); render(); };
const resize = (value: number | ((prior: number) => number)) => { height = typeof value === 'function' ? value(height) : value; actions.push({ generation, height }); render(); };
let onSelect = select, onHeight = resize;
function render() { flushSync(() => root.render(<div className="ide-shell-v2"><section className="bottom-dock"><WorkbenchBottomNavigation selected={selected} problems={problems} onSelect={onSelect} onHeight={onHeight} /></section></div>)); }
render();
const descriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'onclick')!;
let assignments = 0;
Object.defineProperty(HTMLElement.prototype, 'onclick', { ...descriptor, set(this: HTMLElement, value: unknown) {
  if (this.closest('.bottom-dock nav')) assignments++;
  // Forward the original native setter with its actual receiver.
  // oxlint-disable-next-line typescript/unbound-method
  Reflect.apply(descriptor.set!, this, [value]);
} });
const nav = () => document.querySelector('nav[aria-label="底部工具"]')!;
const state = () => ({ selected, height, problems, actions, assignments,
  html: nav().outerHTML, buttons: [...nav().querySelectorAll('button')].map(b => ({ text: b.textContent, pressed: b.getAttribute('aria-pressed'), class: b.className })),
  geometry: [...nav().querySelectorAll('button')].map(b => { const r = b.getBoundingClientRect(); return [r.x,r.y,r.width,r.height]; }) });
Object.assign(window, { navProbe: {
  steady() { const buttons = [...nav().querySelectorAll('button')]; const before = assignments; for (let i = 0; i < 600; i++) render(); return { ...state(), updates: 600, assignments: assignments - before, sameNodes: buttons.every((b,i) => b === nav().querySelectorAll('button')[i]) }; },
  state,
  setProblems(value: number) { problems = value; render(); },
  replaceCallbacks() { generation = 2; onSelect = p => select(p); onHeight = h => resize(h); render(); },
  retire() { Object.defineProperty(HTMLElement.prototype, 'onclick', descriptor); flushSync(() => root.unmount()); return { restored: Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'onclick')!.set === descriptor.set, empty: !document.getElementById('root')!.firstChild }; }
} });
