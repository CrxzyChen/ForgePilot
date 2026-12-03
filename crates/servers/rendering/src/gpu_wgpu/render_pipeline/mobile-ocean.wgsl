struct SeaMaterial { lighting:vec4<f32>, motion:vec4<f32>, shore:vec4<f32>, deep:vec4<f32>, shallow:vec4<f32>, optics:vec4<f32> }
@group(1) @binding(6) var<uniform> sea: SeaMaterial;
struct SeaInput {
    @location(0) position:vec3<f32>, @location(2) uv:vec2<f32>, @location(3) mx:vec4<f32>, @location(4) my:vec4<f32>,
    @location(5) mz:vec4<f32>, @location(6) translation:vec4<f32>,
}
struct SeaVertex { @builtin(position) clip:vec4<f32>, @location(0) world:vec3<f32>, @location(1) slope:vec2<f32> }
@vertex fn sea_vertex(v:SeaInput)->SeaVertex {
    var world=(mat4x4<f32>(v.mx,v.my,v.mz,v.translation)*vec4<f32>(v.position,1.)).xyz;
    let near=1.-smoothstep(145.,340.,distance(world.xz,scene.camera_position.xz));
    if near==0. {return SeaVertex(scene.view_projection*vec4<f32>(world,1.),world,vec2(0.));}
    let t=climate.sky.weather.w*sea.motion.y;
    let w=climate.sky.wind.xy;
    let sea_axis=sea.shore.xy;
    let wind_axis=normalize(sea_axis*.63+vec2<f32>(sea_axis.y,-sea_axis.x)*.78);
    let exposure=select(1.,clamp(v.uv.y,0.,1.),sea.motion.w>3.5);
    let gain=sea.motion.z*(.36+min(length(w),8.)*.17)*exposure;
    let swell=swell_packet(world.xz,t,-sea_axis,10.*sea.motion.x,.43,.7);
    let cross_wave=swell_packet(world.xz,t,wind_axis,4.7*sea.motion.x,.17,3.9);
    let e=(swell.elevation+cross_wave.elevation)*gain;
    world.y+=e.x*near;
    let drift=near*gain*.24*(-sea_axis*swell.orbit.x+wind_axis*cross_wave.orbit.x);
    world=world+vec3<f32>(drift.x,0.,drift.y);
    return SeaVertex(scene.view_projection*vec4<f32>(world,1.),world,e.yz*near);
}
@fragment fn sea_fragment(v:SeaVertex)->@location(0) vec4<f32> {
    let view=normalize(scene.camera_position.xyz-v.world);
    let w=climate.sky.wind.xy;
    let axis=normalize(sea.shore.xy*.63+vec2<f32>(sea.shore.y,-sea.shore.x)*.78);
    let p=v.world.xz;
    let t=climate.sky.weather.w*sea.motion.y;
    let d=distance(scene.camera_position.xyz,v.world);
    let footprint=max(length(dpdx(p)),length(dpdy(p)));
    let filtered=(1.-smoothstep(45.,220.,d))*(1.-smoothstep(.18,.78,footprint/max(.1,sea.motion.x)));
    var detail=vec3<f32>(0.);
    if filtered>0. {detail=swell_packet(p,t,axis+vec2<f32>(.2,-.15),1.9*sea.motion.x,.066,1.8).elevation;}
    let n=normalize(vec3<f32>(-(v.slope.x+detail.y*filtered*sea.motion.z),1.,
        -(v.slope.y+detail.z*filtered*sea.motion.z)));
    let sky=climate.sky;
    let incidence=clamp(dot(n,view),0.,1.);
    let reflected=reflect(-view,n);
    let fresnel=.035+.88*pow(1.-incidence,5.);
    let shoreDistance=dot(p,sea.shore.xy)-sea.shore.z;
    let deep=smoothstep(0.,max(sea.shore.w*3.,2.),shoreDistance);
    let diffuse=mix(sea.shallow.rgb,sea.deep.rgb,deep)*(.12+.75*(1.-sky.horizon.w))*(1.-.37*sky.weather.x);
    let roughness=mix(.19,.58,smoothstep(.1,2.,footprint));
    var color=diffuse;
    if sea.shallow.w>0. {
        color=mix(diffuse,water_reflection(v.world,n,reflected,d,roughness),fresnel*sea.shallow.w);
    }
    let exponent=mix(82.,38.,min(1.,length(w)/8.));
    let filtered_exp=exponent/(1.+exponent*min(.09,dot(fwidth(n),fwidth(n))));
    let glint=pow(max(dot(reflected,sky.sun.xyz),0.),filtered_exp)*(filtered_exp/exponent);
    color+=sky.sun_color.rgb*sky.sun_color.w*glint*sea.shallow.w*.68;
    if filtered==0. || sea.deep.w==0. {return vec4<f32>(color,1.);}
    let crests=smoothstep(.08,.28,length(v.slope)+detail.x*filtered);
    let foam=sea.deep.w*filtered*crests*(.15+.6*(1.-deep))*smoothstep(.42,.78,sky_noise(p*.61));
    return vec4<f32>(mix(color,sky.horizon.rgb*.65+sky.sun_color.rgb*.22*(1.-sky.horizon.w),foam),1.);
}

fn water_sky(dir:vec3<f32>,roughness:f32)->vec3<f32> {
    return coastal_sky(vec3<f32>(dir.x,max(.012,dir.y),dir.z),roughness);
}
