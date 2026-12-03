// UV0.y is the authored height above the root. A root stays fixed at every gust phase.
fn blade_wind(world: vec3<f32>, normal: vec3<f32>, height: f32, strength: f32) -> mat2x3<f32> {
    let axis = vec2<f32>(0.932, 0.362);
    let across = vec2<f32>(-axis.y, axis.x);
    let along = dot(world.xz, axis);
    let side = dot(world.xz, across);
    let time = scene.ambient_and_intensity.z;
    let front = sin(along * 0.41 - time * 2.3 + 0.68 * sin(side * 0.23 - time * 0.47));
    let gust = smoothstep(-0.55, 0.94, front);
    let flutter = sin(along * 2.7 + side * 1.4 - time * 5.2);
    let tilt = strength * (axis * (0.09 + gust * 0.67 + flutter * 0.09)
                         + across * (0.10 * sin(side * 0.57 + time * 1.7)));
    let lean = tilt * height * height;
    let adjusted = normalize(vec3<f32>(normal.x, normal.y - 2.0 * height * dot(normal.xz, tilt), normal.z));
    return mat2x3<f32>(world + vec3<f32>(lean.x, -0.19 * dot(tilt, tilt) * height * height, lean.y), adjusted);
}

fn blade_tone(tone: f32) -> vec3<f32> {
    return mix(vec3<f32>(0.47, 0.59, 0.47), vec3<f32>(1.22, 1.08, 0.79), tone);
}

struct BladeSample { position: vec3<f32>, normal: vec3<f32>, tint: vec3<f32>, }

// Smooth pressure and horizontal derivatives from the four corners of an air cell.
// Shared world coordinates keep the field continuous across mesh and detail boundaries.
fn meadow_air(p: vec2<f32>) -> vec3<f32> {
    let cell = bitcast<vec2<u32>>(vec2<i32>(floor(p)));
    let x = vec4<u32>(cell.x) + vec4<u32>(0u,1u,0u,1u);
    let z = vec4<u32>(cell.y) + vec4<u32>(0u,0u,1u,1u);
    var hash = (x * 1597334677u) ^ (z * 3812015801u);
    hash = (hash ^ (hash >> vec4<u32>(16u))) * 2246822519u;
    hash = (hash ^ (hash >> vec4<u32>(13u))) * 3266489917u;
    hash = hash ^ (hash >> vec4<u32>(16u));
    let corners = vec4<f32>(hash >> vec4<u32>(8u)) * (1.0/16777216.0);
    let f = fract(p);
    let u = f*f*(vec2<f32>(3.0)-2.0*f);
    let du = 6.0*f*(vec2<f32>(1.0)-f);
    let lo = mix(corners.x,corners.y,u.x);
    let hi = mix(corners.z,corners.w,u.x);
    return vec3<f32>(mix(lo,hi,u.y),
        du.x*mix(corners.y-corners.x,corners.w-corners.z,u.y),du.y*(hi-lo));
}

fn sample_blade(world: vec3<f32>, normal: vec3<f32>, tone: f32, height: f32, factor: f32, climate_wind: vec3<f32>, visual_time:f32) -> BladeSample {
    if factor >= -2.0 {
        let bent = blade_wind(world, normal, height, -factor);
        return BladeSample(bent[0], bent[1], blade_tone(tone));
    }
    // The analytic displacement, slope and tip exposure are all zero at the root.
    if height == 0. {
        let root_tint = mix(vec3<f32>(0.44,0.64,0.51),vec3<f32>(1.28,1.20,0.83),tone);
        return BladeSample(world, normalize(normal), root_tint);
    }
    let weather_enabled = climate_wind.z > 0.5;
    let speed = length(climate_wind.xy);
    let gain = select(1.0, min(speed/3.6,1.7),weather_enabled);
    let t = select(scene.ambient_and_intensity.z,visual_time,factor < -4.);
    let tip = smoothstep(0.03,0.58,height);
    let lagged_time = t - 0.18*tip;
    let prevailing = select(vec2<f32>(0.94,0.342),climate_wind.xy/max(speed,.001),weather_enabled && speed>.001);
    let lateral = vec2<f32>(-prevailing.y,prevailing.x);
    // Version 3 anchors wave crests to a persistent terrain coordinate system.
    // Forecast direction only steers the blade response, never the sample origin.
    let stable = factor < -4.;
    let wave_axis = select(prevailing,vec2<f32>(0.94,0.342),stable);
    let valley = vec2<f32>(dot(world.xz,wave_axis),dot(world.xz,vec2(-wave_axis.y,wave_axis.x)));

    // Wider pockets travel along the meadow. Smaller gusts arrive obliquely,
    // and each pocket has a finite width as well as a leading and trailing edge.
    let weather = meadow_air(valley*0.044 + vec2<f32>(-0.085*t,0.024*t)).x;
    let main_uv = valley*vec2<f32>(0.158,0.118)
        + vec2<f32>(-0.47,0.037)*lagged_time + vec2<f32>(0.80,-0.59)*weather;
    let main = meadow_air(main_uv);
    let cross_axis = select(vec2<f32>(0.54,-0.842),prevailing*.22-lateral*.975,weather_enabled);
    let cross_side = vec2<f32>(-cross_axis.y,cross_axis.x);
    let field_cross = select(cross_axis,vec2<f32>(0.54,-0.842),stable);
    let cross_uv = vec2<f32>(dot(world.xz,field_cross)*0.239,
        dot(world.xz,vec2(-field_cross.y,field_cross.x))*0.203)
        + vec2<f32>(-0.43,-0.046)*lagged_time + vec2<f32>(11.73,3.86);
    let cross_flow = meadow_air(cross_uv);
    let push = smoothstep(0.32,0.81,main.x) * (0.53+0.53*weather);
    let side_push = smoothstep(0.39,0.83,cross_flow.x) * (0.89-0.42*weather);
    let heading = normalize(prevailing + lateral*(0.78*(weather-0.5)+0.24*(cross_flow.x-0.5)));
    let side_heading = normalize(cross_axis + cross_side*(0.47*(main.x-0.5)));
    // On the back of a gust, blades overshoot the resting angle and the tips tremble.
    let release = clamp(1.65*(0.47*main.y-0.037*main.z)
        + 0.82*(0.43*cross_flow.y+0.046*cross_flow.z),0.0,1.0);
    let flick = sin(dot(world.xz,vec2<f32>(2.57,-1.89)) - 6.14*t + 1.4*tone);
    let air = heading*(0.085+0.88*push-0.17*release)
        + side_heading*(0.78*side_push) + lateral*((0.024+0.13*release)*flick*tip);
    let tilt = (-factor-select(2.0,4.0,stable))*air*gain;
    // The root is fixed, and slope and displacement both approach zero there.
    let curve = height*height/(0.52+height);
    let slope = height*(1.04+height)/((0.52+height)*(0.52+height));
    let lean = tilt*curve;
    let bent = world + vec3<f32>(lean.x,-0.33*dot(tilt,tilt)*curve,lean.y);
    let n = normalize(vec3<f32>(normal.x,normal.y-slope*dot(normal.xz,tilt),normal.z));
    // Reflected light follows the actual bend and face orientation, keeping
    // stationary and edge-on leaves darker inside the same moving patch.
    let palette = mix(vec3<f32>(0.44,0.64,0.51),vec3<f32>(1.28,1.20,0.83),tone);
    let reveal = tip * clamp(length(air)*gain*0.34 + 1.35*abs(n.y-normal.y),0.0,1.0);
    let exposed = mix(vec3<f32>(1.0),vec3<f32>(1.32,1.19,0.99),reveal);
    return BladeSample(bent,n,palette*exposed);
}

fn meadow_diffuse(nl: f32) -> f32 {
    return max(nl,0.0) + 0.49*max(-nl,0.0) + 0.26*(1.0-abs(nl));
}
