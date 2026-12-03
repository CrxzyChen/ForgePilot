import type { GameContext, SemanticId } from '@aigame/sdk';

export const movement = {
  onFixedUpdate(ctx: GameContext) {
    if (ctx.tick === 1) {
      ctx.writeField(
        'fixture:actor',
        'instance:second-ui',
        '/text',
        '第二场景 · 已保存',
      );
      ctx.setState({ save: ctx.requestSave!('campaign') });
    } else if (ctx.tick >= 2) {
      if (ctx.tick === 2) {
        const result = ctx.takePersistenceResult!(
          (ctx.getState() as { save: SemanticId }).save,
        );
        if (result?.outcome.status !== 'saved')
          throw Error('save completion not restored');
        if (
          ctx.readField('fixture:actor', 'instance:second-ui', '/text') !==
          '第二场景 · 已保存'
        )
          throw Error('wrong scene UI restored');
        ctx.setState({ restoredCompletion: true });
      }
      const previous = ctx.getState() as {
        restoredCompletion: boolean;
        activations?: number;
      };
      const activations =
        (previous.activations ?? 0) +
        ctx
          .inputEvents()
          .filter((event) => event.action === 'input:next' && event.value === 1)
          .length;
      ctx.setState({ ...previous, activations });
      ctx.writeField(
        'fixture:actor',
        'instance:second-ui',
        '/text',
        activations
          ? '第二场景 · 输入' + activations
          : '第二场景 · 第' + ctx.tick + '帧',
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
