import {Ajv2020} from 'ajv/dist/2020.js';
import {deferredSchemaValidator} from './deferred-schema-validator.ts';
import schema from '../../schemas/rendering-features.schema.json' with {type:'json'};
import type {RenderingFeatures} from '../contracts/rendering-features.ts';
import {ProjectError} from '../contracts/project.ts';
const validator=deferredSchemaValidator(()=>new Ajv2020({allErrors:true,strict:true}).compile<RenderingFeatures>(schema));
export function parseRenderingFeatures(value:unknown,project:unknown):RenderingFeatures {
 if(project!=='game-project/10'||!validator.validate(value))throw new ProjectError('RENDER_FEATURE_SOURCE_INVALID','Expected an explicit rendering-features/1, rendering-features/2, rendering-mobile2d/1, rendering-mobile3d/1 or rendering-mobile3d/2–6 profile in Project10.');
 if(value.tier==='base'&&(value.fallback!=='reject'||(Object.values(value.effects).includes('required')||(value.version==='rendering-features/2'&&[value.postProcessing.reflections.mode,value.postProcessing.bloom.mode].includes('required')))))throw new ProjectError('RENDER_FEATURE_BASE_POLICY','Base requires explicit optional/off effects and no tier fallback.');
 if(value.version==='rendering-features/2')return {version:value.version,tier:value.tier,fallback:value.fallback,effects:{...value.effects},postProcessing:{reflections:{...value.postProcessing.reflections},bloom:{...value.postProcessing.bloom}}};
 return {version:value.version,tier:value.tier,fallback:value.fallback,...(value.animatedShadows ? {animatedShadows:true as const} : {}),...(value.environmentReflection ? {environmentReflection:value.environmentReflection} : {}),effects:{automaticExposure:value.effects.automaticExposure,spatialLighting:value.effects.spatialLighting}};
}
export function admitRenderingFeatureComponents(request:RenderingFeatures|undefined,types:readonly string[]){
 if(!request)return;
 if(request.tier==='mobile2d'&&types.some(t=>t.startsWith('render:')&&!['render:camera2d','render:sprite2d','render:shape2d'].includes(t)))throw new ProjectError('RENDER_MOBILE2D_COMPONENT_UNSUPPORTED','The mobile canvas profile admits only 2D render components.');
 if(request.tier==='mobile3d'){
   const climate=request.version==='rendering-mobile3d/4' || request.version==='rendering-mobile3d/5' || request.version==='rendering-mobile3d/6';
   const lod=climate || request.version==='rendering-mobile3d/3';
   const skin=lod || request.version==='rendering-mobile3d/2';
   const allowed=['render:camera3d','render:mesh3d','render:material','render:directional-light'];
   if(skin)allowed.push('render:animation');
   if(lod)allowed.push('render:mesh-lod');
   if(climate)allowed.push('render:day-night','render:weather');
   if(request.environmentReflection==='mobile-environment/1')allowed.push('render:environment');
   if(types.some(t=>t.startsWith('render:')&&!allowed.includes(t)))throw new ProjectError('RENDER_MOBILE3D_COMPONENT_UNSUPPORTED','Component is outside this mobile 3D profile. Day/night and weather require version 4.');
 }
 if(types.some(t=>(['render:camera-exposure','render:exposure-zone'].includes(t)&&request.effects.automaticExposure==='off')||(t==='render:spatial-lighting'&&request.effects.spatialLighting==='off')))throw new ProjectError('RENDER_FEATURE_EFFECT_NOT_DECLARED','Declared effect components require optional or required admission.');
}

export function admitRenderingFeatureValue(request:RenderingFeatures|undefined,type:string,value:Record<string,unknown>):void {
  if(request?.tier==='mobile3d' && request.version!=='rendering-mobile3d/5' && request.version!=='rendering-mobile3d/6' && type==='render:directional-light' && value.shadowEnabled===true)
    throw new ProjectError('RENDER_MOBILE3D_SHADOW_UNSUPPORTED','Mobile 3D directional lights require shadowEnabled=false.');
}
