import assert from 'node:assert/strict';
import test from 'node:test';
import {parseRenderingFeatures,admitRenderingFeatureComponents,admitRenderingFeatureValue} from './rendering-features.ts';

void test('mobile 3D has explicit source, feature settings and component admission',()=>{
  const source={version:'rendering-mobile3d/1',tier:'mobile3d',fallback:'reject',effects:{automaticExposure:'off',spatialLighting:'off'}};
  const request=parseRenderingFeatures(source,'game-project/10');
  assert.deepEqual(request,source);
  admitRenderingFeatureComponents(request,['render:camera3d','render:directional-light','render:mesh3d','render:material','ui:state']);
  admitRenderingFeatureValue(request,'render:directional-light',{shadowEnabled:false});
  assert.throws(()=>admitRenderingFeatureComponents(request,['render:animation']),/mobile 3D/);
  const skinned=parseRenderingFeatures({...source,version:'rendering-mobile3d/2'},'game-project/10');
  admitRenderingFeatureComponents(skinned,['render:animation','render:mesh3d']);
  const lod=parseRenderingFeatures({...source,version:'rendering-mobile3d/3'},'game-project/10');
  admitRenderingFeatureComponents(lod,['render:mesh3d','render:mesh-lod','render:animation']);
  assert.throws(()=>admitRenderingFeatureComponents(lod,['render:stream-cell']),/mobile 3D/);
  for(const older of [request,skinned])assert.throws(()=>admitRenderingFeatureComponents(older,['render:mesh-lod']),/mobile 3D/);
  assert.throws(()=>admitRenderingFeatureComponents(lod,['render:weather']),/mobile 3D/);
  const coast=parseRenderingFeatures({...source,version:'rendering-mobile3d/4'},'game-project/10');
  const sun=parseRenderingFeatures({...source,version:'rendering-mobile3d/5'},'game-project/10');
  const traced=parseRenderingFeatures({...source,version:'rendering-mobile3d/6'},'game-project/10');
  const environment=parseRenderingFeatures({...traced,environmentReflection:'mobile-environment/1'},'game-project/10');
  assert.equal(environment.environmentReflection,'mobile-environment/1');
  admitRenderingFeatureComponents(environment,['render:environment','render:directional-light']);
  assert.throws(()=>admitRenderingFeatureComponents(traced,['render:environment']));
  assert.throws(()=>parseRenderingFeatures({...coast,environmentReflection:'mobile-environment/1'},'game-project/10'));
  assert.throws(()=>parseRenderingFeatures({...traced,environmentReflection:null},'game-project/10'));
  for (const current of [sun,traced]) {
    const enabled={...current,animatedShadows:true};
    assert.deepEqual(parseRenderingFeatures(enabled,'game-project/10'),enabled);
    for (const invalid of [false,null]) assert.throws(()=>parseRenderingFeatures({...current,animatedShadows:invalid},'game-project/10'));
  }
  assert.throws(()=>parseRenderingFeatures({...coast,animatedShadows:true},'game-project/10'));
  assert.equal(traced.version,'rendering-mobile3d/6');
  admitRenderingFeatureComponents(traced,['render:mesh-lod','render:weather','render:animation']);
  admitRenderingFeatureValue(traced,'render:directional-light',{shadowEnabled:true});
  assert.throws(()=>parseRenderingFeatures({...traced,tier:'enhanced'},'game-project/10'));
  admitRenderingFeatureComponents(sun,['render:directional-light','render:day-night','render:weather','render:mesh-lod']);
  admitRenderingFeatureValue(sun,'render:directional-light',{shadowEnabled:true});
  assert.throws(()=>admitRenderingFeatureValue(coast,'render:directional-light',{shadowEnabled:true}),/shadowEnabled=false/);
  admitRenderingFeatureComponents(coast,['render:day-night','render:weather','render:animation','render:mesh-lod']);
  assert.throws(()=>admitRenderingFeatureComponents(lod,['render:day-night']),/mobile 3D/);
  assert.throws(()=>admitRenderingFeatureComponents(coast,['render:water-interaction']),/mobile 3D/);
  assert.throws(()=>admitRenderingFeatureComponents(skinned,['render:weather']),/mobile 3D/);
  assert.throws(()=>admitRenderingFeatureValue(request,'render:directional-light',{shadowEnabled:true}),/shadowEnabled=false/);
  for (const type of ['render:camera2d','render:weather','render:spatial-lighting']) {
    assert.throws(()=>admitRenderingFeatureComponents(request,[type]),/mobile 3D/);
  }
  for (const wrong of [{...source,tier:'mobile2d'},{...source,version:'rendering-features/1'},{...source,fallback:'base'},
    {...source,effects:{automaticExposure:'optional',spatialLighting:'off'}},{...source,postProcessing:{}}]) {
    assert.throws(()=>parseRenderingFeatures(wrong,'game-project/10'));
  }
});
