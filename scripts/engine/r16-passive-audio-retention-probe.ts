// Diagnostic instrumentation only. Weak references never own a native object.
// A surviving weak reference can be uncollected garbage; it is not leak proof.
type Kind = 'context' | 'offline' | 'source' | 'gain' | 'pcm';
const kinds: Kind[] = ['context', 'offline', 'source', 'gain', 'pcm'];
const references: Array<{ kind: Kind; ref: WeakRef<object> }> = [];
const known = new WeakSet<object>();
const finalized: Record<Kind, number> = { context: 0, offline: 0, source: 0, gain: 0, pcm: 0 };
const registry = new FinalizationRegistry<Kind>(kind => { finalized[kind]++; });
function track<T extends object>(value: T, kind: Kind): T {
  if (!known.has(value)) {
    known.add(value); references.push({ kind, ref: new WeakRef(value) }); registry.register(value, kind);
  }
  return value;
}
const NativeContext = window.AudioContext;
window.AudioContext = class extends NativeContext {
  constructor(options?: AudioContextOptions) { super(options); track(this, 'context'); }
  createBufferSource() { return track(super.createBufferSource(), 'source'); }
  createGain() { return track(super.createGain(), 'gain'); }
};
// The original lifecycle counter remains installed underneath this wrapper.
// eslint-disable-next-line typescript/unbound-method -- Reflect.apply retains the OfflineAudioContext receiver.
const decode = OfflineAudioContext.prototype.decodeAudioData;
OfflineAudioContext.prototype.decodeAudioData = function (...args) {
  track(this, 'offline');
  return Reflect.apply(decode, this, args).then((pcm: AudioBuffer) => track(pcm, 'pcm'));
};
Object.assign(window, {
  r16WeakAudio() {
    const created = { context: 0, offline: 0, source: 0, gain: 0, pcm: 0 };
    const alive = { ...created }, contextStates: Record<string, number> = {};
    for (const { kind, ref } of references) {
      created[kind]++;
      const value = ref.deref();
      if (value) {
        alive[kind]++;
        if (kind === 'context' || kind === 'offline') {
          const state = kind + ':' + (value as BaseAudioContext).state;
          contextStates[state] = (contextStates[state] ?? 0) + 1;
        }
      }
    }
    return { created, alive, finalized: { ...finalized }, contextStates,
      collected: Object.fromEntries(kinds.map(kind => [kind, created[kind] - alive[kind]])) };
  },
});
