import type { AnimationCommandInputs } from './animation-inputs.generated.ts';

export type AnimationQueryCommand = keyof AnimationCommandInputs;
export type AnimationQueryRequest<
  C extends AnimationQueryCommand = AnimationQueryCommand,
> = {
  requestId: string;
  command: C;
  input: AnimationCommandInputs[C];
};
export type AnimationQueryProgress = { requestId: string; message: string };
