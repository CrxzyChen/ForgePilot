struct ClimateCamera { ray_basis: mat4x4<f32>, sky: DaySky }
@group(0) @binding(3) var<uniform> climate: ClimateCamera;

fn coastal_sky(ray: vec3<f32>, roughness: f32) -> vec3<f32> {
    let s = climate.sky;
    var color = day_sky_radiance(s, ray, roughness);
    if s.weather.x > 0. && ray.y > 0.04 {
        // A higher, finer cloud deck shears across the lower cumulus.
        let p = ray.xz / (0.14 + ray.y);
        let drift = vec2<f32>(cos(s.wind.w), sin(s.wind.w)) * length(s.wind.xy) * 0.18;
        let streak = sky_noise(vec2<f32>(p.x*1.7+p.y*.7, p.y*7.2-p.x*1.8) + drift);
        let veil = smoothstep(.54,.86,streak) * smoothstep(.04,.31,ray.y)
            * (.08+.23*s.weather.x) * (1.-.86*s.weather.y) * (1.-s.horizon.w);
        color = mix(color, s.horizon.rgb*.55+s.sun_color.rgb*.52, veil);
    }
    return color;
}

struct HorizonVertex { @builtin(position) clip: vec4<f32>, @location(0) ray: vec3<f32> }
@vertex fn horizon_vertex(@builtin(vertex_index) i: u32) -> HorizonVertex {
    let p=vec2<f32>(f32((i<<1u)&2u)*2.-1., f32(i&2u)*2.-1.);
    return HorizonVertex(vec4<f32>(p,1.,1.),(climate.ray_basis*vec4<f32>(p,1.,0.)).xyz);
}
@fragment fn horizon_fragment(input: HorizonVertex) -> @location(0) vec4<f32> {
    let ray=normalize(input.ray);
    let moon=smoothstep(.99978,.99993,dot(ray,-climate.sky.sun.xyz))*climate.sky.horizon.w;
    return vec4<f32>(coastal_sky(ray,0.)+moon*vec3<f32>(.44,.52,.65),1.);
}
