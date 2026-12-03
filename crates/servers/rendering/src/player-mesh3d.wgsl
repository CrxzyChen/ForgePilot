struct PointLight {
  position_radius: vec4<f32>,
  color_intensity: vec4<f32>,
}
struct PointLighting { lights: array<PointLight, 4>, }
@group(0) @binding(3) var<uniform> point_lighting: PointLighting;
@group(1) @binding(0) var material_texture: texture_2d<f32>;
@group(1) @binding(1) var material_sampler: sampler;
@group(2) @binding(0) var emissive_texture: texture_2d<f32>;
@group(2) @binding(1) var emissive_sampler: sampler;
@group(3) @binding(0) var normal_texture: texture_2d<f32>;
@group(3) @binding(1) var normal_sampler: sampler;
@group(3) @binding(2) var metallic_roughness_texture: texture_2d<f32>;
@group(3) @binding(3) var metallic_roughness_sampler: sampler;
@group(3) @binding(4) var occlusion_texture: texture_2d<f32>;
@group(3) @binding(5) var occlusion_sampler: sampler;
struct WaterSettings { motion: vec4<f32>, shore: vec4<f32>, deep: vec4<f32>, shallow: vec4<f32>, optics: vec4<f32>, }
struct MaterialSettings { lighting: vec4<f32>, water: WaterSettings, }
@group(3) @binding(6) var<uniform> material_settings: MaterialSettings;
@group(3) @binding(7) var material_auxiliary: texture_2d<f32>;
@group(3) @binding(8) var material_auxiliary_sampler: sampler;

struct VertexInput {
  @location(0) position: vec3<f32>,
  @location(1) normal: vec3<f32>,
  @location(2) model_0: vec4<f32>,
  @location(3) model_1: vec4<f32>,
  @location(4) model_2: vec4<f32>,
  @location(5) model_3: vec4<f32>,
  @location(6) color: vec4<f32>,
  @location(7) uv: vec2<f32>,
  @location(8) alpha_cutoff: f32,
  @location(9) toon: vec3<f32>,
  @location(10) toon_shadow: vec3<f32>,
  @location(11) outline: vec4<f32>,
  @location(12) outline_normal: vec3<f32>,
  @location(13) emissive: vec3<f32>,
  @location(14) tangent: vec4<f32>,
  @location(15) material_factors: vec3<f32>,
}

struct VertexOutput {
  @builtin(position) clip_position: vec4<f32>,
  @location(0) world_normal: vec3<f32>,
  @location(1) color: vec4<f32>,
  @location(2) uv: vec2<f32>,
  @location(3) @interpolate(flat) alpha_cutoff: f32,
  @location(4) @interpolate(flat) toon: vec3<f32>,
  @location(5) @interpolate(flat) toon_shadow: vec3<f32>,
  @location(6) @interpolate(flat) emissive: vec3<f32>,
  @location(7) tangent: vec4<f32>,
  @location(8) @interpolate(flat) material_factors: vec4<f32>,
  @location(9) world_position: vec3<f32>,
  @location(10) @interpolate(flat) toon_direction: vec3<f32>,
  @location(11) local_position: vec3<f32>,
  @location(12) water_axis_x: vec3<f32>,
  @location(13) water_axis_z: vec3<f32>,
  @location(14) coastal_response:vec2<f32>,
}

fn transform_vertex(input: VertexInput) -> VertexOutput {
  let model = mat4x4<f32>(
    input.model_0,
    input.model_1,
    input.model_2,
    input.model_3,
  );
  var position = input.position;
  var normal = input.normal;
  var response=vec2<f32>(0.);
  if (material_settings.water.motion.w > 2.5) {
    let settings=material_settings.water;
    let swell=ocean_swell(position.xz,settings,scene.ambient_and_intensity.z*settings.motion.y,model);
    let exposure=select(1.,clamp(input.uv.y,0.,1.),settings.motion.w>3.5);
    response=vec2(swell.wash*exposure,swell.shelter);
    position+=swell.offset*exposure;
    normal=normalize(normal-vec3<f32>(swell.slope.x,0.,swell.slope.y)*exposure);
  }
  var world = model * vec4<f32>(position, 1.0);
  var cover=1.;
  if input.outline.x<0. && input.outline.y<0. {
    let ground=grid_surface(material_texture,world.xz,input.outline.z<0.);
    cover=ground.y;
    world.y+=ground.x-(1.-cover)*max(0.,input.uv.y)*length(input.model_1.xyz);
  }
  var output: VertexOutput;
  output.clip_position = scene.view_projection * world;
  let x = input.model_0.xyz;
  let y = input.model_1.xyz;
  let z = input.model_2.xyz;
  let determinant = dot(x, cross(y, z));
  let normal_matrix = mat3x3<f32>(cross(y, z), cross(z, x), cross(x, y));
  output.world_normal = normalize((normal_matrix * normal) / determinant);
  output.color = input.color;
  output.uv = select(input.uv,vec2<f32>(cover,input.uv.y),input.outline.x<0. && input.outline.y<0. && input.outline.z<0.);
  output.alpha_cutoff = input.alpha_cutoff;
  output.toon = input.toon;
  output.toon_shadow = input.toon_shadow;
  output.emissive = input.emissive;
  output.tangent = vec4<f32>(mat3x3<f32>(x,y,z)*input.tangent.xyz,input.tangent.w*sign(determinant));
  let surface=lod_surface(input.material_factors.z);
  output.material_factors = vec4<f32>(input.material_factors.xy,surface.x,select(surface.y,-(1.-surface.z),surface.z>0.));
  output.world_position = world.xyz;
  if input.material_factors.x < 0.0 {
    let bent = sample_blade(world.xyz, output.world_normal, input.uv.x, input.uv.y * length(y)*cover, input.material_factors.x, vec3<f32>(environment.sky.wind.xy,select(0.,1.,environment.sky.zenith.w>1.5)),scene.ambient_and_intensity.z);
    output.world_position = bent.position;
    output.world_normal = bent.normal;
    output.clip_position = scene.view_projection * vec4<f32>(bent.position, 1.0);
    output.color = vec4<f32>(input.color.rgb * bent.tint, input.color.a);
  }
  output.toon_direction = mat3x3<f32>(x,y,z) * material_settings.lighting.yzw;
  output.local_position = vec3<f32>(input.position.x,position.y,input.position.z);
  output.water_axis_x = x;
  output.water_axis_z = z;
  output.coastal_response=response;
  // Distance bands and water are disjoint material variants. Reuse the two
  // water basis interpolators to stay inside the desktop varying limit.
  if input.outline.x<0. {
    output.alpha_cutoff=-3.;
    output.water_axis_x=input.outline.xyz;
    output.water_axis_z=vec3<f32>(input.outline.w,0.,0.);
  }
  return output;
}

@vertex
fn vs_main(input: VertexInput) -> VertexOutput { return transform_vertex(input); }

@vertex
fn vs_outline(input: VertexInput) -> VertexOutput {
  var expanded = input;
  expanded.position += input.outline_normal * input.outline.x;
  expanded.color = vec4<f32>(input.outline.yzw, input.color.a);
  return transform_vertex(expanded);
}

@fragment
fn fs_outline(input: VertexOutput) -> @location(0) vec4<f32> {
  if input.material_factors.w != 1. {
    let share=input.material_factors.w;
    let mask=select(vec2<f32>(1.,1.+share),vec2<f32>(share,0.),share>0.);
    if !coverage_keep(mask,input.clip_position.xy) {discard;}
  }
  let alpha = input.color.a * textureSample(material_texture, material_sampler, input.uv).a;
  if (input.alpha_cutoff >= 0.0 && alpha < input.alpha_cutoff) { discard; }
  return vec4<f32>(input.color.rgb,1.0);
}

@fragment
fn fs_main(input: VertexOutput, @builtin(front_facing) front_facing: bool) -> @location(0) vec4<f32> {
  if input.material_factors.w != 1. {
    let share=input.material_factors.w;
    let mask=select(vec2<f32>(1.,1.+share),vec2<f32>(share,0.),share>0.);
    if !coverage_keep(mask,input.clip_position.xy) {discard;}
  }
  if (water_scene.plane.z > 0.5 && input.world_position.y < water_scene.plane.x + 0.015) { discard; }
  if (material_settings.water.motion.w > 0.5) { return shade_water(input); }
  var mapped_normal = normalize(input.world_normal);
  let sampled_normal = textureSample(normal_texture, normal_sampler, input.uv).xyz*2.0-1.0;
  if(input.material_factors.x>0.0){
    let tangent=normalize(input.tangent.xyz-mapped_normal*dot(mapped_normal,input.tangent.xyz));
    let bitangent=cross(mapped_normal,tangent)*input.tangent.w;
    mapped_normal=normalize(mat3x3<f32>(tangent,bitangent,mapped_normal)*normalize(vec3<f32>(sampled_normal.xy*input.material_factors.x,sampled_normal.z)));
  }
  let normal = select(-mapped_normal, mapped_normal, front_facing);
  let nl = dot(normalize(normal), -scene.light_direction.xyz);
  let diffuse = select(max(nl,0.0), meadow_diffuse(nl), input.material_factors.x < -2.0);
  let visibility=layered_shadow_visibility(input.world_position);
  let spatial_capture=spatial.settings.w<0.;
  var occlusion=1.;
  var material_occlusion=1.;
  if(!spatial_capture){material_occlusion=mix(1.0,textureSample(occlusion_texture,occlusion_sampler,input.uv).r,material_settings.lighting.x);occlusion=material_occlusion*world_environment_visibility(input.world_position,normal);}
  let indirect_sample=spatial_indirect(input.world_position);
  let probe=light_probe_sample(input.world_position,normal);
  let probe_weight=select(0.,light_probe_blend_weight(input.world_position)*probe.a,!spatial_capture);
  let probe_enabled=probe_weight>0.;
  let ambient_power=select(scene.ambient_and_intensity.x*occlusion*indirect_sample.a,0.,environment.rotation_enabled.z>0.5||spatial_capture);
  let lighting = ambient_power*(1.-probe_weight)
    + diffuse * scene.ambient_and_intensity.y * visibility;
  var illumination = vec3<f32>(lighting);
  if (input.toon.x >= 0.0) {
    var controlled_diffuse = diffuse;
    if (length(input.toon_direction)>0.0) {
      controlled_diffuse = max(dot(normalize(normal),normalize(input.toon_direction)),0.0);
    }
    var band = 0.0;
    for (var i = 1u; i < 8u; i += 1u) {
      if (f32(i) >= input.toon.z) { break; }
      let threshold = input.toon.x + f32(i) / input.toon.z - 0.5;
      var step_value = select(0.0, 1.0, controlled_diffuse >= threshold);
      if (input.toon.y > 0.0) { step_value = smoothstep(threshold - input.toon.y * 0.5, threshold + input.toon.y * 0.5, controlled_diffuse); }
      band += step_value;
    }
    band /= input.toon.z - 1.0;
    illumination = mix(input.toon_shadow, vec3<f32>(1.0), band)
      * (ambient_power*(1.-probe_weight) + scene.ambient_and_intensity.y * visibility);
  }
  var sampled = textureSample(material_texture, material_sampler, input.uv);
  if input.alpha_cutoff == -3. {
    let band=vec4<f32>(input.water_axis_x,input.water_axis_z.x);
    if band.y<0. && band.z<0. && input.uv.x<0.14 {discard;}
    if !band_keep(band,input.world_position,scene.camera_position.xyz,input.clip_position.xy) {discard;}
    if band.y<0. {sampled=vec4<f32>(1.);}
  }
  var emission = input.emissive * textureSample(emissive_texture,emissive_sampler,input.uv).rgb;
  let pbr_data = textureSample(metallic_roughness_texture,metallic_roughness_sampler,input.uv);
  let alpha = input.color.a * sampled.a;
  if (input.alpha_cutoff >= 0.0 && alpha < input.alpha_cutoff) { discard; }
  var base=input.color.rgb*sampled.rgb;
  let eye=scene.camera_position.xyz-input.world_position;
  let view=eye/max(length(eye),0.000001);
  let metal=input.material_factors.y*pbr_data.b;
  var rough=input.material_factors.z*pbr_data.g;
  // MATERIAL_GRAPH_SURFACE
  let wet=environment.sky.weather.z*smoothstep(0.15,0.8,normal.y);
  if(wet>0.0 && input.material_factors.y>=0.0 && !spatial_capture){
    base*=1.-wet*0.24*(1.-metal);
    rough=mix(rough,max(0.12,rough*0.48),wet*0.8);
  }
  let local=point_response(input,normal,base,view,metal,rough);
  if(input.material_factors.y>=0.0){
    let direct=pbr_direct(base,normal,view,-normalize(scene.light_direction.xyz),metal,rough);
    var ambient=base*(1.0-metal)*ambient_power*scene.light_color.rgb;
    if(probe_enabled){
      let nv=clamp(dot(normal,view),0.001,1.);let f0=mix(vec3(0.04),base,metal);
      let f=f0+(max(vec3(1.-rough),f0)-f0)*pow(1.-nv,5.);
      let diffuse_factor=(vec3(1.)-f)*(1.-metal)*base;
      var reflected=vec3(0.);
      var fallback=ambient+base*(1.-metal)*indirect_sample.rgb;
      if(environment.rotation_enabled.z>0.5||local_reflections.count.x>0.){
        reflected=environment_specular_pbr(base,normal,view,input.world_position,metal,rough)*occlusion*indirect_sample.a;
        fallback=diffuse_factor*environment_irradiance(normal)*occlusion*indirect_sample.a+base*(1.-metal)*indirect_sample.rgb;
      }
      ambient=reflected+mix(fallback,diffuse_factor*probe.rgb*material_occlusion,probe_weight);
    }else{
      if((environment.rotation_enabled.z>0.5||local_reflections.count.x>0.)&&!spatial_capture){ambient=environment_pbr(base,normal,view,input.world_position,metal,rough)*occlusion*indirect_sample.a;}
      ambient+=base*(1.-metal)*indirect_sample.rgb;
    }
    return vec4<f32>(ambient+direct*scene.ambient_and_intensity.y*visibility*scene.light_color.rgb+local+emission,select(1.0,alpha,input.alpha_cutoff < -1.5));
  }
  var indirect=base*indirect_sample.rgb;if(environment.rotation_enabled.z>0.5&&!spatial_capture){indirect+=base*environment_irradiance(normal)*occlusion*indirect_sample.a;}
  if(probe_enabled){indirect=mix(indirect,base*probe.rgb*material_occlusion,probe_weight);}
  return vec4<f32>(
    input.color.rgb * sampled.rgb * scene.light_color.rgb * illumination + indirect + local + emission,
    select(1.0, alpha, input.alpha_cutoff < -1.5),
  );
}

// Four private, bounded lights. No ambient or shadow contribution is multiplied
// per point; the directional path retains ownership of both.
fn point_response(input:VertexOutput,n:vec3<f32>,base:vec3<f32>,v:vec3<f32>,metal:f32,rough:f32)->vec3<f32>{
  var sum=vec3<f32>(0.0);
  for(var i=0u;i<4u;i+=1u){
    let point=point_lighting.lights[i];
    let radius=point.position_radius.w;
    if(radius<=0.0 || point.color_intensity.w<=0.0){continue;}
    let delta=point.position_radius.xyz-input.world_position;
    let distance=length(delta);
    if(distance>=radius){continue;}
    let l=select(n,delta/max(distance,0.000001),distance>0.000001);
    let relative=distance/radius;
    let window=1.0-relative*relative*relative*relative;
    let attenuation=window*window/max(distance*distance,1.0);
    var response=base*max(dot(n,l),0.0);
    if(input.material_factors.y>=0.0){
      response=pbr_direct(base,n,v,l,metal,rough);
    }else if(input.toon.x>=0.0){
      let diffuse=max(dot(n,l),0.0);
      var band=0.0;
      for(var b=1u;b<8u;b+=1u){
        if(f32(b)>=input.toon.z){break;}
        let threshold=input.toon.x+f32(b)/input.toon.z-0.5;
        var step_value=select(0.0,1.0,diffuse>=threshold);
        if(input.toon.y>0.0){step_value=smoothstep(threshold-input.toon.y*0.5,threshold+input.toon.y*0.5,diffuse);}
        band+=step_value;
      }
      response=base*mix(input.toon_shadow,vec3<f32>(1.0),band/(input.toon.z-1.0));
    }
    sum+=response*point.color_intensity.rgb*(point.color_intensity.w*attenuation);
  }
  return sum;
}

