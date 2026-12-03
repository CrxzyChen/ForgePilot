import { cachedCopyPlan } from './r16-cached-copy-plan.ts';

/** Experiment-only. Ambiguous graph identity uses the original native full copy. */
export function createSafePayloadSender() {
  const names = ['renderSnapshot', 'nativeAudioSnapshot'];
  const cached: Record<string, { value: object; members: Set<object> }> = {};
  const reset = () => { for (const name of names) delete cached[name]; };
  function members(root: object): Set<object> | undefined {
    const seen = new Set<object>(), active = new Set<object>();
    const visit = (value: unknown): boolean => {
      if (!value || typeof value !== 'object') return typeof value !== 'function' && typeof value !== 'symbol';
      if (active.has(value)) return false;
      if (seen.has(value)) return true;
      const array = Array.isArray(value), proto = Object.getPrototypeOf(value);
      if (!Object.isFrozen(value) || (proto !== (array ? Array.prototype : Object.prototype) && proto !== null)) return false;
      seen.add(value); active.add(value);
      for (const key of Reflect.ownKeys(value)) {
        if (typeof key !== 'string') return false;
        const field = Object.getOwnPropertyDescriptor(value, key)!;
        if (!Object.hasOwn(field, 'value') || (!field.enumerable && !(array && key === 'length')) || !visit(field.value)) return false;
      }
      active.delete(value); return true;
    };
    return visit(root) ? seen : undefined;
  }
  return {
    reset,
    encode(value: unknown) {
      const full = () => { reset(); return { mode: 'full' as const, runtime: value }; };
      if (!value || typeof value !== 'object') return full();
      const selected: Record<string, { snapshot: object; value: object; members: Set<object> }> = {};
      for (const name of names) {
        const field = Object.getOwnPropertyDescriptor(value, name);
        if (!field) continue;
        if (!Object.hasOwn(field, 'value')) return full();
        const snapshot = field.value;
        if (!snapshot) continue;
        if (typeof snapshot !== 'object') return full();
        const payload = Object.getOwnPropertyDescriptor(snapshot, 'payload');
        if (!payload || !Object.hasOwn(payload, 'value') || !payload.value || typeof payload.value !== 'object') return full();
        const old = cached[name];
        const proof = old?.value === payload.value ? old.members : members(payload.value);
        if (!proof) return full();
        selected[name] = { snapshot, value: payload.value, members: proof };
      }
      const a = selected[names[0]!], b = selected[names[1]!];
      if (!a && !b) return full();
      // Also catches sharing between a newly replaced graph and a reused graph.
      if (a && b) for (const node of a.members) if (b.members.has(node)) return full();
      const header = new Set<object>();
      const visitHeader = (item: unknown): boolean => {
        if (!item || typeof item !== 'object') return typeof item !== 'function' && typeof item !== 'symbol';
        if (header.has(item) || a?.members.has(item) || b?.members.has(item)) return false;
        header.add(item);
        const array = Array.isArray(item), proto = Object.getPrototypeOf(item);
        if (proto !== (array ? Array.prototype : Object.prototype) && proto !== null) return false;
        for (const key of Reflect.ownKeys(item)) {
          if (typeof key !== 'string') return false;
          const field = Object.getOwnPropertyDescriptor(item, key)!;
          if (!Object.hasOwn(field, 'value') || (!field.enumerable && !(array && key === 'length'))) return false;
          if (key === 'payload' && (item === a?.snapshot || item === b?.snapshot)) continue;
          if (!visitHeader(field.value)) return false;
        }
        return true;
      };
      if (!visitHeader(value)) return full();
      const runtime: Record<string, unknown> = { ...value }, updates: Record<string, unknown> = {};
      for (const name of names) {
        const next = selected[name];
        if (!next) { delete cached[name]; continue; }
        updates[name] = cached[name]?.value === next.value ? { reuse: true } : { replace: next.value };
        if (cached[name]?.value !== next.value) cached[name] = { value: next.value, members: next.members };
        runtime[name] = { ...(runtime[name] as object), payload: undefined };
      }
      return { mode: 'compact' as const, runtime, updates };
    },
  };
}

export function createSafePayloadReceiver(makePlan = cachedCopyPlan) {
  const names = ['renderSnapshot', 'nativeAudioSnapshot'];
  let payloads: Record<string, unknown> = {}, plan: (() => unknown) | undefined;
  const reset = () => { payloads = {}; plan = undefined; };
  const invalid = (): never => { throw Error('FULL_STATE_RELAY_PAYLOAD'); };
  return {
    reset,
    decode(value: unknown) {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid();
      const wire = value as { mode?: unknown; runtime?: Record<string, unknown>; updates?: Record<string, unknown> };
      if (wire.mode === 'full' && Object.keys(wire).length === 2 && Object.hasOwn(wire, 'runtime')) {
        reset(); return wire.runtime;
      }
      if (wire.mode !== 'compact' || Object.keys(wire).length !== 3 || !wire.runtime || typeof wire.runtime !== 'object'
        || !wire.updates || typeof wire.updates !== 'object' || Array.isArray(wire.updates)
        || Object.keys(wire.updates).some(key => !names.includes(key))) return invalid();
      const next: Record<string, unknown> = {}; let changed = !plan;
      for (const name of names) {
        if (!Object.hasOwn(wire.updates, name)) {
          if (Object.hasOwn(payloads, name)) changed = true;
          continue;
        }
        const update = wire.updates[name] as { replace?: unknown; reuse?: unknown }, snapshot = wire.runtime[name] as { payload?: unknown };
        if (!update || typeof update !== 'object' || Array.isArray(update) || Object.keys(update).length !== 1
          || !snapshot || typeof snapshot !== 'object' || !Object.hasOwn(snapshot, 'payload') || snapshot.payload !== undefined) return invalid();
        if (Object.hasOwn(update, 'replace')) {
          if (!update.replace || typeof update.replace !== 'object') return invalid();
          next[name] = update.replace; changed = true;
        } else if (update.reuse === true && Object.hasOwn(payloads, name)) next[name] = payloads[name];
        else return invalid();
      }
      const nextPlan = changed ? makePlan(next) : plan!;
      const copies = nextPlan() as Record<string, unknown>;
      for (const name of names) if (Object.hasOwn(next, name)) (wire.runtime[name] as { payload?: unknown }).payload = copies[name];
      payloads = next; plan = nextPlan;
      return wire.runtime;
    },
  };
}
