const animationMachineSafeTick = (tick) =>
  Number.isSafeInteger(tick) && tick >= 0;
/** One deterministic simulation step. Parameter updates occur before transition selection.
 * Active fades finish before another transition can start. At most one starts per tick.
 * Equal priorities resolve by semantic transition ID, never declaration order.
 */
/** @param {import('./animation-state-machine.ts').AnimationMachine} machine
 * @param {import('../contracts/animation-bindings.ts').AnimationMachineState} previous
 * @param {number} tick
 * @param {Record<string, number | boolean>} parameters
 * @returns {import('../contracts/animation-bindings.ts').AnimationMachineState}
 */
export function stepAnimationMachine(machine, previous, tick, parameters = {}) {
  if (
    previous.machineId !== machine.id ||
    !animationMachineSafeTick(tick) ||
    tick !== previous.tick + 1
  )
    throw new RangeError('Machine requires the next fixed simulation tick.');
  const next = JSON.parse(JSON.stringify(previous));
  for (const [id, value] of Object.entries(parameters)) {
    const p = machine.parameters.find((p) => p.id === id);
    if (
      !p ||
      typeof p.default !== typeof value ||
      (typeof value === 'number' && !Number.isFinite(value))
    )
      throw new RangeError('Unknown parameter or invalid value.');
    Object.defineProperty(next.parameters, id, {
      value,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  next.tick = tick;
  if (next.transition) {
    const b = next.transition.blend;
    if (tick < b.startTick + b.durationTicks) return next;
    next.transition = null;
  }
  const eligible = machine.transitions
    .filter(
      (t) =>
        t.from === next.stateId &&
        t.conditions.every((c) => {
          const value = next.parameters[c.parameterId];
          return c.operator === 'eq'
            ? value === c.value
            : c.operator === 'gt'
              ? value > c.value
              : value < c.value;
        }),
    )
    .sort(
      (a, b) =>
        b.priority - a.priority || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
  const t = eligible[0];
  if (!t) return next;
  if (!animationMachineSafeTick(tick + t.durationTicks))
    throw new RangeError('Transition exceeds safe tick range.');
  const target = machine.states.find((s) => s.id === t.to);
  const to = {
    ...next.playback,
    clipId: target.clipId,
    anchorTick: tick,
    positionTick: 0,
    loop: target.loop,
  };
  next.stateId = target.id;
  if (t.durationTicks > 0)
    next.transition = {
      id: t.id,
      blend: {
        schemaVersion: '1.0.0',
        from: next.playback,
        to,
        startTick: tick,
        durationTicks: t.durationTicks,
      },
    };
  next.playback = to;
  return next;
}
