import {validNativeAudioRoutingBus,validNativeAudioStereoListener} from './native-audio-v3.ts';
import { deferredSchemaValidator } from './deferred-schema-validator.ts';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { ProjectError } from '../contracts/project.ts';
import schema from '../../schemas/native-audio-source-v2.schema.json' with { type: 'json' };
import type {
  NativeAudioBindingsV2,
  NativeAudioBusV2,
  NativeAudioListenerV2,
  NativeAudioEmitterV2,
} from '../contracts/native-audio-v2.ts';

const ajv = new Ajv2020({ allErrors: true, strict: true, strictNumbers: true });
ajv.addSchema(schema);
const source = deferredSchemaValidator(() => ajv.compile<NativeAudioBindingsV2>({ $ref: schema.$id }));
const bus = deferredSchemaValidator(() => ajv.compile<NativeAudioBusV2>({ $ref: schema.$id + '#/$defs/bus' }));
const listener = deferredSchemaValidator(() => ajv.compile<NativeAudioListenerV2>({
  $ref: schema.$id + '#/$defs/listener',
}));
const emitter = deferredSchemaValidator(() => ajv.compile<NativeAudioEmitterV2>({
  $ref: schema.$id + '#/$defs/emitter',
}));

export const validNativeAudioBindingsV2 = (
  value: unknown,
): value is NativeAudioBindingsV2 => source.validate(value);
export const validNativeAudioBusV2 = (
  value: unknown,
): value is NativeAudioBusV2 => bus.validate(value);
export const validNativeAudioListenerV2 = (
  value: unknown,
): value is NativeAudioListenerV2 => listener.validate(value);
export const validNativeAudioEmitterV2 = (
  value: unknown,
): value is NativeAudioEmitterV2 =>
  emitter.validate(value) && value.maximumDistance > value.referenceDistance;

/** Authoring validates the whole candidate, including cross-field intervals. */
export function validateNativeAudio2Authoring(
  type: string,
  value: unknown,
): void {
  const valid =
    type === 'audio:bus'
      ? validNativeAudioBusV2(value) || validNativeAudioRoutingBus(value)
      : type === 'audio:listener'
        ? validNativeAudioListenerV2(value) || validNativeAudioStereoListener(value)
        : type === 'audio:emitter'
          ? validNativeAudioEmitterV2(value)
          : true;
  if (!valid)
    throw new ProjectError(
      'NATIVE_AUDIO2_COMPONENT_INVALID',
      `Invalid ${type} candidate; use the installed audio2 schema and valid gain/position/distance bounds.`,
    );
}
