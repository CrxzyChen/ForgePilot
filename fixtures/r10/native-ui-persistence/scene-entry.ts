import type { GameContext, SemanticId } from '@aigame/sdk';

export const movement = {
  onFixedUpdate(ctx: GameContext) {
    if (ctx.tick === 0) {
      ctx.setState({ load: ctx.requestLoad!('campaign') });
    } else if (ctx.tick === 1) {
      const result = ctx.takePersistenceResult!(
        (ctx.getState() as { load: SemanticId }).load,
      );
      if (result?.outcome.status !== 'missing')
        throw Error('expected missing save');
      ctx.requestScene!('fixture:second');
    } else {
      throw Error('old scene continued after replacement');
    }
  },
};
