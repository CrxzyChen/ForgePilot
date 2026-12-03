interface Context {
  readInput(action: string): number | null;
  readField(object: string, component: string, pointer: string): number;
  writeField(
    object: string,
    component: string,
    pointer: string,
    value: number,
  ): void;
}
export const movement = {
  onFixedUpdate(ctx: Context) {
    const movement = ctx.readInput('input:move') ?? 0;
    if (movement !== 0)
      ctx.writeField(
        'fixture:actor',
        'instance:transform',
        '/position/x',
        ctx.readField('fixture:actor', 'instance:transform', '/position/x') +
          movement,
      );
  },
};
