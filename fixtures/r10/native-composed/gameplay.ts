import { defineSystem, type GameContext, type SemanticId } from '@aigame/sdk';

// Installed by the fixture author through ordinary component creation commands.
const actor: SemanticId = 'native-suite:actor';
const counter: SemanticId = 'REPLACE:COUNTER';
const transform: SemanticId = 'REPLACE:TRANSFORM';
const protectedComponent: SemanticId = 'REPLACE:PROTECTED';
function check(value: boolean, message: string): asserts value {
  if (!value) throw Error(message);
}
function rejects(call: () => unknown, code: string) {
  try {
    call();
  } catch (error) {
    check((error as { code: string }).code === code, `Expected ${code}`);
    return;
  }
  throw Error(`Missing rejection: ${code}`);
}
let eventContext: GameContext | undefined;
export const producer = defineSystem({
  onFixedUpdate(ctx) {
    const input = ctx.readInput('input:move-right') ?? 0;
    check(typeof input === 'number', 'numeric input');
    ctx.writeField(actor, counter, '/n', ctx.tick + input);
    ctx.setState(((ctx.getState() as number | null) ?? 0) + 1);
    ctx.randomU32();
    ctx.emit('native-suite:count', ctx.tick);
    if (ctx.tick === 0 || ctx.tick === 20) {
      const mapping = ctx.instantiatePrefab(
        'native-suite:prefab/actor',
        'native-suite:temporary',
      );
      check(mapping[actor] === 'native-suite:temporary', 'prefab identity');
    }
    if (ctx.tick === 15 || ctx.tick === 30)
      ctx.destroy('native-suite:temporary');
  },
});
export const consumer = defineSystem({
  onEvent(event, ctx) {
    check(
      event.type === 'native-suite:count' &&
        event.sourceSystem === 'native-suite:producer',
      'event identity',
    );
    check(event.payload === ctx.tick - 1, 'ordered deferred event');
    ctx.setState(((ctx.getState() as number | null) ?? 0) + 1);
    eventContext = ctx;
  },
  onFixedUpdate(ctx) {
    if (eventContext)
      rejects(
        () => eventContext!.readField(actor, counter, '/n'),
        'SDK_VIEW_EXPIRED',
      );
    check(
      ctx.queryObjects().includes('native-suite:temporary') ===
        (ctx.tick < 15 || (ctx.tick >= 20 && ctx.tick < 30)),
      'structure safe point',
    );
    const [n] = ctx.readBatch([
      { object: actor, component: counter, pointer: '/n' },
    ]);
    const input = ctx.readInput('input:move-right') ?? 0;
    check(typeof input === 'number', 'numeric input');
    check(n === ctx.tick + input, 'write visibility');
    const view = ctx.readView(actor, transform);
    ctx.writeBatch([
      {
        object: actor,
        component: transform,
        pointer: '/position/x',
        value: n!,
      },
    ]);
    rejects(() => view.read('/position/x'), 'SDK_VIEW_EXPIRED');
    rejects(
      () =>
        ctx.writeField('native-suite:protected', protectedComponent, '/n', 999),
      'SDK_WRITE_DENIED',
    );
    check(
      ctx.readField('native-suite:protected', protectedComponent, '/n') === 0,
      'denied write mutated state',
    );
    // FAILURE_INJECTION
  },
});
