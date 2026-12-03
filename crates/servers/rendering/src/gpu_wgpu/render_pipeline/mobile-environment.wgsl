struct MobileEnvironment {
    tint_intensity: vec4<f32>,
    rotation_width_last_level: vec4<f32>,
}
@group(0) @binding(9) var<uniform> mobile_env: MobileEnvironment;
@group(0) @binding(10) var mobile_radiance: texture_2d<f32>;
@group(0) @binding(11) var mobile_radiance_sampler: sampler;

fn mobile_environment_uv(d: vec3<f32>) -> vec2<f32> {
    let cs = mobile_env.rotation_width_last_level.xy;
    let x = cs.x*d.x-cs.y*d.z;
    let z = cs.y*d.x+cs.x*d.z;
    return vec2<f32>(atan2(z,x)*0.15915494+0.5,acos(clamp(d.y,-1.,1.))*0.31830989);
}

fn mobile_environment_light(base: vec3<f32>, n: vec3<f32>, v: vec3<f32>, metal: f32, rough: f32) -> vec3<f32> {
    if mobile_env.tint_intensity.w <= 0. || metal < 0. { return vec3<f32>(0.); }
    let dimensions = mobile_env.rotation_width_last_level.zw;
    // Approximate the angular width of the GGX lobe in latitude-longitude
    // texels. Grazing dielectric reflections still use the reflected eye ray.
    let lod = clamp(log2(max(1., dimensions.x * 0.19 * rough * rough)), 0., dimensions.y);
    let spec = textureSampleLevel(mobile_radiance,mobile_radiance_sampler,mobile_environment_uv(reflect(-v,n)),lod).rgb;
    let nv=clamp(dot(n,v),0.,1.);
    let f0=mix(vec3<f32>(.04),base,metal);
    let fresnel=f0+(max(vec3<f32>(1.-rough),f0)-f0)*pow(1.-nv,5.);
    // The scene's ambient term already supplies diffuse lighting. The panorama
    // contributes only the view-dependent reflection, with one filtered lookup.
    return spec*fresnel*mobile_env.tint_intensity.rgb*mobile_env.tint_intensity.w;
}
