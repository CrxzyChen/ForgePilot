import type { GameContext } from '@aigame/sdk';
export const run = {
  onFixedUpdate(ctx: GameContext) {
    if (!ctx.readAnimation || !ctx.controlAnimation)
      throw Error('Animation capability unavailable');
    const a = ctx.readAnimation('animation-instance:a'),
      b = ctx.readAnimation('animation-instance:b');
    const expected = [0, 0, 1, 11, 13, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20];
    if (
      ctx.tick < expected.length &&
      Math.abs(a.sourceTick - expected[ctx.tick]) > 1e-10
    )
      throw Error('clock continuity ' + ctx.tick + ' ' + a.sourceTick);
    if (ctx.tick === 0) {
      ctx.controlAnimation({ instance: a.instance, control: { op: 'pause' } });
      ctx.controlAnimation({
        instance: b.instance,
        control: { op: 'speed', numerator: 2, denominator: 1 },
      });
      if (!ctx.readAnimation(a.instance).playing)
        throw Error('premature command');
    }
    if (ctx.tick === 1)
      ctx.controlAnimation({ instance: a.instance, control: { op: 'resume' } });
    if (ctx.tick === 2)
      ctx.controlAnimation({
        instance: a.instance,
        control: { op: 'seek', position_tick: 10 },
      });
    if (ctx.tick === 3)
      ctx.controlAnimation({
        instance: a.instance,
        control: { op: 'speed', numerator: 2, denominator: 1 },
      });
    if (ctx.tick === 4)
      ctx.controlAnimation({
        instance: a.instance,
        control: { op: 'play', clip: 'clip:other', looping: false },
      });
    if (ctx.tick > 0 && b.absoluteTick !== 30 + ctx.tick * 2)
      throw Error('independent clock');
    let denied = false;
    try {
      ctx.writeField('actor:a', 'instance:clock', '/positionTick', 100);
    } catch (e) {
      if (
        !(
          e &&
          typeof e === 'object' &&
          'code' in e &&
          e.code === 'SDK_ENGINE_WRITE_DENIED'
        )
      )
        throw e;
      denied = true;
    }
    if (!denied) throw Error('ownership bypass');
    ctx.setState({ a, b });
  },
};
