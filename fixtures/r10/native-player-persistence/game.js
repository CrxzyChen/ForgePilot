exports.movement = {
  onFixedUpdate(ctx) {
    if (ctx.tick === 0) {
      ctx.setState({ load: ctx.requestLoad('campaign') });
    } else if (ctx.tick === 1) {
      const result = ctx.takePersistenceResult(ctx.getState().load);
      if (result?.outcome.status !== 'missing') throw Error('expected missing initial save');
      ctx.setState({ save: ctx.requestSave('campaign') });
    } else if (ctx.tick === 2) {
      const result = ctx.takePersistenceResult(ctx.getState().save);
      if (result?.outcome.status !== 'saved') throw Error('saved completion not restored');
      ctx.setState({ restoredCompletion: true });
    }
    ctx.writeField('fixture:actor', 'instance:transform', '/position/x', ctx.tick);
  },
};
