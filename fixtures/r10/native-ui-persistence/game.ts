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
      ctx.writeField(
        'fixture:actor',
        'instance:ui',
        '/text',
        '已保存 · 中文状态',
      );
      ctx.setState({ save: ctx.requestSave!('campaign') });
    } else {
      if (ctx.tick === 2) {
        const result = ctx.takePersistenceResult!(
          (ctx.getState() as { save: SemanticId }).save,
        );
        if (result?.outcome.status !== 'saved')
          throw Error('save completion not restored');
        if (
          ctx.readField('fixture:actor', 'instance:ui', '/text') !==
          '已保存 · 中文状态'
        )
          throw Error('UI state not restored');
        ctx.setState({ restoredCompletion: true });
      }
      ctx.writeField(
        'fixture:actor',
        'instance:ui',
        '/text',
        '继续运行 · 第' + ctx.tick + '帧',
      );
    }
    ctx.writeField(
      'fixture:actor',
      'instance:transform',
      '/position/x',
      ctx.tick,
    );
  },
};
