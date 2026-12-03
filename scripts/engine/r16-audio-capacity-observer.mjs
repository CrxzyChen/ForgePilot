// Private diagnostic transform only; never imported by the shipping renderer.
const owners = [], retired = [], seen = new WeakMap();
let cycle = -1;
function track(value) {
  let row = seen.get(value);
  if (!row) {
    if (owners.length >= 128) throw Error('AUDIO_RESIDENCY_OBSERVER_OWNER_LIMIT');
    row = { id: owners.length + 1, cycle, ref: new WeakRef(value) };
    owners.push(row);
    seen.set(value, row);
  }
  return row;
}
export function observeAudioResidency(Class) {
  const update = Class.prototype.update, dispose = Class.prototype.dispose;
  if (typeof update !== 'function' || typeof dispose !== 'function' ||
      typeof Object.getOwnPropertyDescriptor(Class.prototype, 'residency')?.get !== 'function' ||
      typeof Object.getOwnPropertyDescriptor(Class.prototype, 'capacity')?.get !== 'function')
    throw Error('AUDIO_RESIDENCY_OBSERVER_CONTRACT');
  Class.prototype.update = function(...args) { track(this); return update.apply(this, args); };
  Class.prototype.dispose = function(...args) {
    const row = track(this), result = dispose.apply(this, args);
    const record = status => {
      if (retired.length >= 256) throw Error('AUDIO_RESIDENCY_OBSERVER_EVENT_LIMIT');
      retired.push({ id: row.id, cycle: row.cycle, status, residency: this.residency, capacity: this.capacity });
    };
    void result.then(() => record('FULFILLED'), () => record('REJECTED'));
    return result;
  };
}
window.r16AudioResidencyCycle = value => {
  if (!Number.isInteger(value) || value !== cycle + 1) throw Error('AUDIO_RESIDENCY_CYCLE');
  cycle = value;
};
window.r16AudioResidencySnapshot = () => ({
  cycle, created: owners.length,
  owners: owners.flatMap(row => {
    const value = row.ref.deref();
    return value ? [{ id: row.id, cycle: row.cycle, residency: value.residency, capacity: value.capacity }] : [];
  }),
  retired: structuredClone(retired),
});
