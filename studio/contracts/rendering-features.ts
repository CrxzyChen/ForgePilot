/** Cold project intent. Device facts and effective selection belong to Rendering. */
type Mode='off'|'optional'|'required';
export type PostProcessing={reflections:{mode:Mode;steps:number;distanceMilli:number;thicknessMilli:number;strengthPermille:number};bloom:{mode:Mode;radius:number;thresholdMilli:number;strengthPermille:number}};
type Common={animatedShadows?:true;environmentReflection?:'mobile-environment/1';tier:'base'|'enhanced'|'mobile2d'|'mobile3d';fallback:'reject'|'base';effects:{automaticExposure:Mode;spatialLighting:Mode}};
export type RenderingFeatures=Common & ({version:'rendering-features/1'|'rendering-mobile2d/1'|'rendering-mobile3d/1'|'rendering-mobile3d/2'|'rendering-mobile3d/3'|'rendering-mobile3d/4'|'rendering-mobile3d/5'|'rendering-mobile3d/6'}|{version:'rendering-features/2';postProcessing:PostProcessing});
