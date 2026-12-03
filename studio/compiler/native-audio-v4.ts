import {compileNativeAudioV3} from './native-audio-v3.ts';
import type {NativeAudioSourceV4} from '../contracts/native-audio-v3.ts';
import {ProjectError} from '../contracts/project.ts';
import {Ajv2020} from 'ajv/dist/2020.js';
import {deferredSchemaValidator} from '../resource-validation/deferred-schema-validator.ts';
import schema from '../../schemas/native-audio-source-v4.schema.json' with {type:'json'};
const validate=deferredSchemaValidator(()=>new Ajv2020({allErrors:true,strict:true}).compile(schema));
/** Cold compiler reuse, never output fallback. /3 continues to reject /4 input. */
export function compileNativeAudioV4(...args:Parameters<typeof compileNativeAudioV3>):NativeAudioSourceV4 {
 const [value,...rest]=args;
 if(!validate.validate(value))throw new ProjectError('NATIVE_AUDIO_ADVANCED_INVALID','Expected exact native-audio-bindings/4.');
 const result=compileNativeAudioV3({...value as Record<string,unknown>,version:'native-audio-bindings/3'},...rest);
 return {...result,version:'native-audio-controls/4'};
}
