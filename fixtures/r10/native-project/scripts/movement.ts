interface Field {
  object: string;
  component: string;
  pointer: string;
}
interface GameContext {
  readInput(action: string): number | null;
  readBatch(fields: Field[]): number[];
  writeBatch(fields: Array<Field & { value: number }>): void;
}
export const movement = {
  onFixedUpdate(ctx: GameContext) {
    const field = {
      object: 'fixture:actor',
      component: 'instance:position',
      pointer: '/x',
    };
    const [x] = ctx.readBatch([field]);
    ctx.writeBatch([
      { ...field, value: x + (ctx.readInput('input:move') ?? 0) },
    ]);
  },
};
