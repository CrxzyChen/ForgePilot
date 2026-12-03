@group(2) @binding(0) var reflection_scene: acceleration_structure;
struct RayMaterial { tint:vec3<f32>, triangle:u32, emission:vec3<f32>, pad:u32 }
@group(2) @binding(1) var<storage,read> ray_materials:array<RayMaterial>;
@group(2) @binding(2) var<storage,read> ray_triangles:array<vec2<u32>>;

fn water_reflection(world:vec3<f32>,n:vec3<f32>,dir:vec3<f32>,range:f32,roughness:f32)->vec3<f32> {
    if range>=180. || dir.y<=0. {return water_sky(dir,roughness);}
    var query:ray_query;
    rayQueryInitialize(&query,reflection_scene,RayDesc(0u,255u,.025,180.,world+n*.035,dir));
    rayQueryProceed(&query);
    let hit=rayQueryGetCommittedIntersection(&query);
    if hit.kind==RAY_QUERY_INTERSECTION_NONE {return water_sky(dir,roughness);}
    let material=ray_materials[hit.instance_custom_data];
    let tri=ray_triangles[select(0u,material.triangle+hit.primitive_index,material.triangle>0u)];
    let texel=unpack4x8unorm(tri.x).rgb;
    let base=material.tint*select(texel/12.92,pow((texel+.055)/1.055,vec3<f32>(2.4)),texel>vec3<f32>(.04045));
    let local=unpack4x8unorm(tri.y).rgb*2.-1.;
    let w=hit.world_to_object;
    var normal=normalize(vec3<f32>(dot(w[0].xyz,local),dot(w[1].xyz,local),dot(w[2].xyz,local)));
    normal=select(normal,-normal,dot(normal,dir)>0.);
    let light=max(dot(normal,-normalize(scene.light_direction.xyz)),0.);
    let indirect=day_sky_irradiance(climate.sky,normal)*climate.sky.ground.w;
    let radiance=material.emission+base*(scene.ambient_and_intensity.x+indirect+light*scene.light_color.rgb*scene.ambient_and_intensity.y);
    let fade=max(smoothstep(150.,180.,hit.t),smoothstep(150.,180.,range));
    // Buildings and boats fully replace the reflected sky before the fade starts.
    if fade<=0. {return radiance;}
    return mix(radiance,water_sky(dir,roughness),fade);
}
