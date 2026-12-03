// Scene captures are renderer-owned, versioned material optics remain resource-owned.
@group(0) @binding(5) var water_scene_color: texture_2d<f32>;
@group(0) @binding(6) var water_scene_depth: texture_depth_2d;
@group(0) @binding(7) var water_mirror_color: texture_2d<f32>;
@group(0) @binding(8) var water_scene_sampler: sampler;
struct WaterImpulse { origin_age:vec4<f32>, shape:vec4<f32>, plane:vec4<f32> }
struct WaterInteractions { header:vec4<f32>, rows:array<WaterImpulse,32> }
@group(0) @binding(14) var<uniform> water_interactions:WaterInteractions;
fn water_uv(clip:vec4<f32>)->vec2<f32> {
  return clip.xy/clip.w*vec2<f32>(0.5,-0.5)+vec2<f32>(0.5);
}
fn water_bottom(uv:vec2<f32>)->vec4<f32> {
  let size=textureDimensions(water_scene_depth);
  let pixel=clamp(vec2<i32>(uv*vec2<f32>(size)),vec2<i32>(0),vec2<i32>(size)-vec2<i32>(1));
  let depth=textureLoad(water_scene_depth,pixel,0);
  // textureLoad returns a texel-center depth. Reconstruct on that same ray:
  // using the original subpixel UV gives alternating above/below-plane results
  // on shallow banks, especially in large worlds.
  let sampled_uv=(vec2<f32>(pixel)+vec2<f32>(0.5))/vec2<f32>(size);
  let clip=vec4<f32>(sampled_uv*vec2<f32>(2.0,-2.0)+vec2<f32>(-1.0,1.0),depth,1.0);
  let world=water_scene.inverse_view_projection*clip;
  return vec4<f32>(world.xyz/world.w,select(0.0,1.0,depth<0.99999));
}
// Bounded four-wave surface normals; all animation stays in the renderer.
// Shore distance is authored asset-root XZ, not a sampled scene depth.
fn water_hash(p: vec2<f32>) -> f32 {
  var p3 = fract(vec3<f32>(p.xyx) * 0.1031);
  p3 += vec3<f32>(dot(p3, p3.yzx + vec3<f32>(33.33)));
  return fract((p3.x + p3.y) * p3.z);
}
fn water_noise(p: vec2<f32>) -> f32 {
  let i = floor(p); let f = fract(p); let u = f*f*(vec2<f32>(3.0)-2.0*f);
  return mix(mix(water_hash(i),water_hash(i+vec2<f32>(1.0,0.0)),u.x),
    mix(water_hash(i+vec2<f32>(0.0,1.0)),water_hash(i+vec2<f32>(1.0,1.0)),u.x),u.y);
}
fn water_wave(p:vec2<f32>, d:vec2<f32>, k:f32, phase:f32, footprint:f32) -> vec2<f32> {
  // Fade frequencies smaller than a pixel instead of shimmering at the horizon.
  let visible=1.0-smoothstep(0.6,2.6,k*footprint);
  return d*cos(dot(p,d)*k+phase)*visible;
}
// Short crests travel through a slower group, bend across its width, then
// disappear. Each band keeps its own dispersion and pixel-footprint cutoff.
fn short_wave(p:vec2<f32>,t:f32,dir:vec2<f32>,wavelength:f32,seed:f32,footprint:f32)->vec2<f32>{
  let k=6.2831853/wavelength;
  let omega=sqrt(9.81*k+.000074*k*k*k);
  let phase=dot(p,dir)*k;
  let cross_phase=dot(p,vec2(-dir.y,dir.x))*k;
  let packet=.15*(phase-.50*omega*t)+.21*cross_phase+seed;
  let envelope=smoothstep(-.75,.79,cos(packet+.51*sin(.27*cross_phase+seed)));
  let bend=.22*cross_phase-.16*omega*t+seed;
  let crest=phase-omega*t+.96*sin(bend)+.54*sin(packet*1.72);
  let tilt=dir+vec2(-dir.y,dir.x)*(.21*cos(bend)+.19*cos(1.72*packet));
  return tilt*(cos(crest)+.16*sin(2.*crest))*(.16+.84*envelope)
    *(1.-smoothstep(.65,2.15,k*footprint));
}
fn wind_chop(p:vec2<f32>,time:f32,footprint:f32)->vec2<f32>{
  return .19*short_wave(p,time,vec2(.30,.954),.82,.9,footprint)
    +.14*short_wave(p,time,vec2(-.58,.815),.51,3.6,footprint)
    +.092*short_wave(p,time,vec2(.71,.704),.31,1.5,footprint)
    +.065*short_wave(p,time,vec2(-.15,.989),.18,5.8,footprint)
    +.042*short_wave(p,time,vec2(.54,.842),.116,7.1,footprint);
}
fn crest_froth(along:f32,offshore:f32,time:f32,scale:f32,footprint:f32)->f32 {
  let drift=offshore+time*0.47*sqrt(9.81*7.3*scale/6.2831853);
  let foam_uv=vec2<f32>(along,drift);
  let folds=vec2<f32>(water_noise(foam_uv*0.73),water_noise(foam_uv*1.13+8.9));
  let strand=water_noise(foam_uv*vec2<f32>(1.3,3.8)+1.7*folds);
  let grain_uv=vec2<f32>(along*0.86+drift*0.51,drift*0.86-along*0.51);
  let grain=mix(water_noise(grain_uv*12.+folds*2.1),0.5,smoothstep(0.02,0.09,footprint));
  // Stretch and fold a thin foam film. Thicker patches meet at the edges of
  // open cells; the fine filaments integrate to coverage in the distance.
  let area=strand*.77+grain*.23;
  let film=1.-smoothstep(.025,.13,abs(area-.49));
  let caps=smoothstep(.52,.73,area);
  let density=(.42*film+.72*caps)*(.70+.30*grain);
  return mix(density,.25,smoothstep(.045,.32,footprint));
}
struct OceanSurface { offset:vec3<f32>, slope:vec2<f32>, wash:f32, shelter:f32 }
fn ocean_swell(position:vec2<f32>, w:WaterSettings, time:f32,model:mat4x4<f32>)->OceanSurface {
  let along=-w.shore.xy;
  let across=vec2<f32>(-along.y,along.x);
  let scale=w.motion.x;
  let heading=normalize(along+across*0.48);
  let primary=swell_packet(position,time,heading,7.3*scale,0.36,0.8);
  var field=primary.elevation+swell_packet(position,time,along-across*0.86,4.6*scale,0.18,3.7).elevation
    +swell_packet(position,time,across+along*0.14,2.9*scale,0.072,1.3).elevation
    +swell_packet(position,time,along-across*0.27,1.72*scale,0.045,5.4).elevation;
  let shore_distance=dot(position,w.shore.xy)-w.shore.z;
  let depth_factor=clamp((shore_distance+scale)/(2.5*scale),0.,1.);
  let shoal=shoaling(position,w.shore,scale);
  let shore_gradient=0.88*6.*depth_factor*(1.-depth_factor)*w.shore.xy/(2.5*scale);
  let swell_gain=wind_swell_gain();
  let gain=swell_gain*min(scale,4.)*w.motion.z;
  let x=model[0].xz;let z=model[2].xz;
  let inv=1./(x.x*z.y-x.y*z.x);
  let local_from_world=mat2x2<f32>(vec2(z.y,-x.y)*inv,vec2(-z.x,x.x)*inv);
  let wind_speed=length(environment.sky.wind.xy);
  var fetch=heading;var chop=1.;
  if(environment.sky.zenith.w>1.5){
    if(wind_speed>.001){fetch=normalize(local_from_world*environment.sky.wind.xy);}
    chop=smoothstep(.1,4.,wind_speed);
  }
  let side=vec2(-fetch.y,fetch.x);
  field+=chop*(swell_packet(position,time,fetch+side*.36,1.72*scale,.082,2.9).elevation
    +swell_packet(position,time,fetch-side*.71,1.16*scale,.048,5.1).elevation);
  let grad_y=gain*(field.yz*shoal+field.x*shore_gradient);
  // The orbital motion of the dominant wave compresses its crest. Apply the
  // inverse horizontal Jacobian to keep shading attached to the displaced face.
  let orbit_gain=min(1.36*gain,1.25*scale);
  let displacement=heading*(orbit_gain*shoal*primary.orbit.x);
  let grad_orbit=orbit_gain*(primary.orbit.yz*shoal+primary.orbit.x*shore_gradient);
  let slope=grad_y-grad_orbit*dot(heading,grad_y)/max(.35,1.+dot(heading,grad_orbit));
  var surface=OceanSurface(vec3<f32>(displacement.x,gain*field.x*shoal,displacement.y),slope,0.,0.);
  let world=model[3].xz+x*position.x+z*position.y;
  let world_heading=normalize(x*heading.x+z*heading.y);
  let transverse=vec2(-world_heading.y,world_heading.x);
  let speed=sqrt(9.81*7.3*scale/6.2831853)*length(x*heading.x+z*heading.y);
  var scatter=vec3<f32>(0.);
  var overlap=0.;
  for(var i=0u;i<u32(water_scene.plane.w);i+=1u){
    let rock=water_scene.obstacles[i];let delta=world-rock.center.xy;
    let radius=rock.center.z;
    if(dot(delta,delta)>pow(radius*4.5+2.,2.)){continue;}
    let axial=vec2(dot(delta,rock.axes.xy),dot(delta,rock.axes.zw));
    let diagonal=vec2(dot(delta,rock.diagonals.xy),dot(delta,rock.diagonals.zw));
    let faces=abs(axial)-rock.half_size.xy;
    var outward=rock.axes.xy*sign(axial.x);var edge=faces.x;
    if(faces.y>edge){edge=faces.y;outward=rock.axes.zw*sign(axial.y);}
    let mid=.5*(rock.limits.xz+rock.limits.yw);
    let facets=abs(diagonal-mid)-.5*(rock.limits.yw-rock.limits.xz);
    if(facets.x>edge){edge=facets.x;outward=rock.diagonals.xy*sign(diagonal.x-mid.x);}
    if(facets.y>edge){edge=facets.y;outward=rock.diagonals.zw*sign(diagonal.y-mid.y);}
    let radial=delta/max(.001,length(delta));
    let normal=outward*.60+radial*.40;
    let distance=max(0.,edge);
    let blocking=smoothstep(.12,1.15,radius)*smoothstep(.025,.035+.33*gain*abs(model[1].y),rock.center.w);
    let extent=(1.-smoothstep(2.8*radius+1.,4.3*radius+1.7,length(delta)))*blocking;
    let face=clamp(-dot(normal,world_heading),0.,1.);
    let lateral=dot(delta,transverse);let downstream=dot(delta,world_heading);
    let breadth=length(vec2(dot(transverse,rock.axes.xy),dot(transverse,rock.axes.zw))*rock.half_size.xy);
    let shelter=smoothstep(-.15*radius,.65*radius,downstream)
      *(1.-smoothstep(.25*breadth,1.25*breadth,abs(lateral)))*exp(-distance/(2.3*radius+.2))*extent;
    surface.shelter=max(surface.shelter,shelter);
    // Trace a delayed crest to its point of impact on the section. Incoming
    // energy returns off the windward face; some travels around the shoulders.
    let hit=position-local_from_world*(normal*distance);
    let arrived=time-distance/speed;
    let incoming=incident_at(hit,arrived,along,heading,scale);
    let incident=incoming.height;
    let fade=extent*exp(-distance/(1.65*radius+.30));
    overlap+=fade;
    let reflectivity=(.21+.88*face)*fade;
    // Refracted side crests enter the wave shadow with a longer path.
    let wrapped=swell_packet(position,time-(breadth+.65*distance)/speed,
      heading,7.3*scale,.36,.8).elevation;
    let energy=gain*shoal;
    let impact=crest_impact(incident);
    let runup=impact*exp(-distance/(.39+.24*radius))*(.19+.92*face);
    scatter.x+=energy*(reflectivity*incident+runup*.48+shelter*.60*wrapped.x);
    let omega=sqrt(9.81*6.2831853/(7.3*scale));
    let radial_slope=(reflectivity*incoming.orbit*omega/speed-runup*.48/(.39+.24*radius));
    scatter+=vec3(0.,energy*(radial_slope*vec2(dot(normal,x),dot(normal,z))+shelter*.60*wrapped.yz));
    // Earlier crests send residual foam away from the wall after run-up.
    let earlier=swell_packet(hit,time-.62-distance/(.46*speed),heading,7.3*scale,.36,.8).elevation.x;
    let churn=fade*(.31+.69*face)*(.97*impact+.79*smoothstep(.015,.26,earlier));
    surface.wash=max(surface.wash,churn*smoothstep(.015,.43,energy));
  }
  surface.offset*=1.-.84*surface.shelter;
  scatter/=max(1.,overlap);
  surface.offset.y+=scatter.x;
  surface.slope=surface.slope*(1.-.84*surface.shelter)+scatter.yz;
  return surface;
}
fn rain_wave(position:vec2<f32>,time:f32,footprint:f32)->vec2<f32>{
  let tiles=vec2<f32>(dot(position,vec2<f32>(0.8,0.6)),dot(position,vec2<f32>(-0.6,0.8)))*3.2;
  let cell=floor(tiles);
  let clock=time*(1.25+0.95*water_hash(cell+13.))+water_hash(cell);
  let seed=cell+vec2<f32>(floor(clock)*1.71,11.);
  let center=0.25+0.50*vec2<f32>(water_hash(seed),water_hash(seed+37.));
  let delta=fract(tiles)-center;
  let radius=length(delta);
  let age=fract(clock);
  let ring=(radius-age*(0.15+0.09*water_hash(seed+21.)))*38.;
  return delta/max(0.008,radius)*sin(ring*2.)*exp(-ring*ring)*smoothstep(0.,0.10,age)
    *(1.-smoothstep(0.36,0.97,age))*(1.-smoothstep(0.009,0.075,footprint));
}
// Analytic damped rings in world units. Captured origins never follow an emitter.
fn interaction_surface(position:vec3<f32>,footprint:f32)->vec3<f32>{
  var result=vec3<f32>(0.0);
  for(var i=0u;i<u32(water_interactions.header.x);i+=1u){
    let e=water_interactions.rows[i];
    let delta=position.xz-e.origin_age.xy;let radius=length(delta);
    let age=e.origin_age.z;let life=clamp(age/e.origin_age.w,0.0,1.0);
    let front=e.shape.x+e.shape.y*age;
    let width=max(0.22+e.shape.x*0.22+age*0.16,footprint*0.7);
    let edge=(radius-front)/width;
    let envelope=exp(-edge*edge*1.5)*smoothstep(0.0,0.08,life)*(1.0-smoothstep(0.25,1.0,life));
    let radial=delta/max(radius,0.05);
    result+=vec3<f32>(radial*sin(edge*3.1)*envelope*e.shape.z,
      envelope*e.shape.w*(0.4+0.6*water_noise(position.xz*1.8+vec2<f32>(age*0.1))));
  }
  return vec3<f32>(clamp(result.xy,vec2<f32>(-0.6),vec2<f32>(0.6)),clamp(result.z,0.0,1.0));
}
fn shade_water(input:VertexOutput) -> vec4<f32> {
  let w=material_settings.water;
  let p=input.local_position.xz;
  let time=scene.ambient_and_intensity.z*w.motion.y;
  let footprint=max(length(dpdx(p)),length(dpdy(p)));
  let k=6.283185307/w.motion.x;
  let drift=vec2<f32>(time*0.035,-time*0.024);
  let warp=vec2<f32>(water_noise(p/w.motion.x*0.32+drift),water_noise(p/w.motion.x*0.47-drift+vec2<f32>(7.3,2.8)));
  let q=p+(warp-vec2<f32>(0.5))*w.motion.x*0.65;
  let groups=0.65+0.5*water_noise(p/w.motion.x*0.19-vec2<f32>(time*0.03,0.0));
  let detail_strength=select(1.0,0.31,w.motion.w>2.5);
  let driven=w.motion.w>2.5 && environment.sky.zenith.w>1.5;
  let wind_speed=length(environment.sky.wind.xy);
  let wind_gain=select(1.,clamp(wind_speed/3.,0.,1.9),driven);
  let slope=detail_strength*w.motion.z*groups*mix(0.48,1.,wind_gain)*(
    water_wave(q,vec2<f32>(0.6,0.8),k*0.47,-time*0.8,footprint)*0.36+
    water_wave(q,vec2<f32>(-0.28,0.96),k*0.83,-time*1.11,footprint)*0.34+
    water_wave(q,vec2<f32>(0.8,0.6),k*1.31,-time*1.52,footprint)*0.22+
    water_wave(q,vec2<f32>(-0.6,0.8),k*2.27,-time*2.06,footprint)*0.17+
    water_wave(q,vec2<f32>(0.96,0.28),k*4.9,-time*3.3,footprint)*0.10+
    water_wave(q,vec2<f32>(-0.8,0.6),k*9.3,-time*4.4,footprint)*0.065);
  let ocean=w.motion.w>2.5;
  var fine_slope=vec2<f32>(0.);
  if(ocean){
    if(driven){
      let wind=vec3<f32>(environment.sky.wind.x,0.,environment.sky.wind.y);
      let local=vec2<f32>(dot(wind,normalize(input.water_axis_x)),dot(wind,normalize(input.water_axis_z)));
      let direction=local/max(0.001,length(local));
      let crosswind=vec2<f32>(-direction.y,direction.x);
      let crest_flow=input.world_normal.xz*(.42*w.motion.x);
      let advected=p+crest_flow;
      let wave=wind_chop(vec2<f32>(dot(advected,crosswind),dot(advected,direction)),time,footprint);
      fine_slope=w.motion.z*wind_gain*(wave.x*crosswind+wave.y*direction);
      if(environment.sky.weather.y>0.){
        let shelter=1.-0.70*smoothstep(1.,7.,wind_speed);
        fine_slope+=rain_wave(p,time,footprint)*environment.sky.weather.y*0.13*shelter;
      }
    }else{fine_slope=w.motion.z*wind_chop(p,time,footprint);}
  }
  let interaction=interaction_surface(input.world_position,max(length(dpdx(input.world_position.xz)),length(dpdy(input.world_position.xz))));
  var macro_normal=normalize(input.world_normal);
  if(ocean){
    let rest_up=normalize(cross(input.water_axis_z,input.water_axis_x));
    macro_normal=normalize(mix(macro_normal,rest_up*sign(dot(rest_up,macro_normal)),smoothstep(0.18,2.4,footprint/w.motion.x)));
  }
  let axis_x=normalize(input.water_axis_x);
  let axis_z=normalize(input.water_axis_z);
  let long_normal=macro_normal-axis_x*slope.x-axis_z*slope.y-vec3<f32>(interaction.x,0.0,interaction.y);
  let fine_normal=(axis_x*fine_slope.x+axis_z*fine_slope.y)*(1.-.62*input.coastal_response.y);
  let n=normalize(long_normal-fine_normal);
  let v=normalize(scene.camera_position.xyz-input.world_position);
  let r=reflect(-v,n);
  let sky_uv=vec2<f32>(atan2(r.z,r.x)/6.283185307+0.5,acos(clamp(r.y,-1.0,1.0))/3.141592654);
  let authored_rough=clamp(input.material_factors.z,0.06,1.0);
  let unresolved=0.12*w.motion.z*smoothstep(0.025,0.25,footprint);
  let rough=select(authored_rough,min(1.0,sqrt(authored_rough*authored_rough+unresolved*unresolved)),ocean);
  var sky=textureSampleLevel(material_auxiliary,material_auxiliary_sampler,sky_uv,rough*4.0).rgb;
  if(environment.rotation_enabled.z>0.5){
    if(ocean && environment.sky.zenith.w>0.5){
      var sky_fill=environment.sky;
      sky_fill.sun_color.w=0.0;
      let sky_ray=normalize(vec3<f32>(r.x,max(0.008,r.y),r.z));
      let lobe=clamp(rough+.12*wind_gain+.22*smoothstep(.02,.35,footprint),rough,1.);
      sky=day_sky_radiance(sky_fill,sky_ray,lobe)*environment.tint_intensity.w;
    }else{sky=environment_radiance(r,rough);}
  }
  let fresnel=0.02+0.98*pow(1.0-clamp(dot(n,v),0.0,1.0),5.0);
  let distance=dot(p,w.shore.xy)-w.shore.z;
  let tint=input.color.rgb*textureSample(material_texture,material_sampler,input.uv).rgb;
  let depth_color=mix(w.shallow.rgb,w.deep.rgb,smoothstep(0.0,w.shore.w*3.5,max(distance,0.0)))*tint;
  let occlusion=mix(1.0,textureSample(occlusion_texture,occlusion_sampler,input.uv).r,material_settings.lighting.x);
  let fill=scene.ambient_and_intensity.x*occlusion+scene.ambient_and_intensity.y*0.18;
  var diffuse_fill=vec3(max(fill,0.03));
  if(environment.rotation_enabled.z>0.5){diffuse_fill=environment_irradiance(n)*occlusion;}
  var base=depth_color*diffuse_fill;
  let visibility=layered_shadow_visibility(input.world_position);
  let light=-normalize(scene.light_direction.xyz);
  let irradiance=scene.ambient_and_intensity.y*visibility*scene.light_color.rgb;
  let relative_height=(input.local_position.y-w.optics.x)/max(.01,min(4.,w.motion.x)*w.motion.z);
  var direct:vec3<f32>;
  if(ocean){
    let glint_normal=normalize(long_normal-0.62*fine_normal);
    let alpha=rough*rough;
    let slope_spread=0.16*w.motion.z;
    let glint_rough=min(1.,sqrt(sqrt(alpha*alpha+slope_spread*slope_spread)));
    direct=direct_interface(vec3<f32>(0.0),0.0,vec3<f32>(0.0204),glint_normal,v,light,glint_rough);
    base+=depth_color*irradiance*(max(light.y,0.)*0.24);
    // Shorter optical paths let sunlight through the raised, backlit face.
    let backlight=pow(clamp(dot(-light,v),0.,1.),2.);
    let thin=smoothstep(-.02,.53,relative_height)*smoothstep(.02,.55,w.motion.z);
    base+=sqrt(max(w.shallow.rgb,vec3<f32>(0.)))*vec3<f32>(.07,.28,.21)
      *irradiance*(thin*(.12+.88*backlight));
  }else{direct=pbr_direct(depth_color,n,v,light,0.0,rough);}
  let sun=direct*irradiance;
  var reflected=sky*scene.light_color.rgb*clamp(fill,0.02,1.2);
  if(environment.rotation_enabled.z>0.5){reflected=sky;}
  if(ocean){reflected=mix(base,reflected,0.4+0.6*smoothstep(-0.40,0.16,r.y));}
  var contact=0.0;
  if (w.motion.w > 1.5 && water_scene.plane.y > 0.5) {
    let screen=water_uv(scene.view_projection*vec4<f32>(input.world_position,1.0));
    var refract_uv=clamp(screen+vec2<f32>(n.x,-n.z)*0.012*w.optics.y,vec2<f32>(0.001),vec2<f32>(0.999));
    let surface_y=select(water_scene.plane.x,input.world_position.y,ocean);
    var shore_bottom=vec4<f32>(0.);
    if(ocean){
      shore_bottom=water_bottom(screen);
      refract_uv=screen;
      if(shore_bottom.w>.5 && shore_bottom.y<surface_y){
        let depth=surface_y-shore_bottom.y;
        let ray=refract(-v,n,.75);
        let hit=input.world_position+ray*min(depth/max(.3,-ray.y),w.optics.z*2.);
        let clip=scene.view_projection*vec4<f32>(hit,1.);
        if(clip.w>.01){
          let delta=water_uv(clip)-screen;
          refract_uv=clamp(screen+delta*min(w.optics.y,.024/max(.0001,length(delta))),vec2<f32>(.001),vec2<f32>(.999));
        }
        contact=1.-smoothstep(.035,.50,depth);
      }
    }
    var bottom=water_bottom(refract_uv);
    // Reject foreground silhouettes instead of pulling dry objects across the waterline.
    if (bottom.w<0.5 || bottom.y>=surface_y-0.01) {
      refract_uv=screen;
      if(ocean){bottom=shore_bottom;}else{bottom=water_bottom(refract_uv);}
    }
    if (bottom.w>0.5 && bottom.y<surface_y-0.01) {
      let depth=max(surface_y-bottom.y,0.0);
      let submerged=textureSampleLevel(water_scene_color,water_scene_sampler,refract_uv,0.0).rgb;
      if(ocean){
        let ray=refract(-v,n,0.75);
        let through=depth/max(0.35,-ray.y);
        // Tiny bubbles in breaking water shorten the view of the submerged
        // rock. The column clears again as the reflected crest moves away.
        let entrained=clamp(input.coastal_response.x,0.,1.);
        let attenuation=vec3<f32>(2.1,.85,.63)/max(w.optics.z,.1)+vec3<f32>(2.8)*entrained;
        let transmittance=exp(-through*attenuation)*w.optics.y;
        base+=entrained*(1.-exp(-through*1.8))*vec3<f32>(.055,.135,.122)*diffuse_fill;
        base=mix(base,submerged,transmittance);
      }else{
        let path=length(bottom.xyz-input.world_position);
        let transmission=exp(-path/max(w.optics.z,0.1));
        base=mix(base,submerged,transmission*w.optics.y);
      }
      if(!ocean){contact=(1.0-smoothstep(0.02,0.7,depth))*0.35;}
    }
    let mirror_clip=water_scene.reflection_view_projection*vec4<f32>(input.world_position+vec3<f32>(n.x,0.0,n.z)*w.motion.x*0.12,1.0);
    let mirror_uv=water_uv(mirror_clip);
    var mirror=textureSampleLevel(water_mirror_color,water_scene_sampler,clamp(mirror_uv,vec2<f32>(0.001),vec2<f32>(0.999)),0.0);
    if(ocean){
      // The planar capture represents mean sea level. A displaced, tilted
      // facet only sees a fraction of that image; soften reflection silhouettes.
      let blur=(1.+6.*length(n.xz))/vec2<f32>(textureDimensions(water_mirror_color));
      mirror=mirror*.5+.25*(textureSampleLevel(water_mirror_color,water_scene_sampler,mirror_uv+blur,0.)
        +textureSampleLevel(water_mirror_color,water_scene_sampler,mirror_uv-blur,0.));
      mirror.a*=1.-.55*smoothstep(.06,.55,length(n.xz));
    }
    let inside=all(mirror_uv>=vec2<f32>(0.0)) && all(mirror_uv<=vec2<f32>(1.0)) && mirror_clip.w>0.0;
    reflected=mix(reflected,mirror.rgb,mirror.a*w.optics.w*select(0.0,1.0,inside));
  }
  var water=base*(1.0-fresnel*w.shallow.w)+reflected*fresnel*w.shallow.w+sun
    +point_response(input,n,depth_color,v,0.0,rough);
  // Two offset swash packets break at different along-shore phases; small remnants
  // fade behind their fronts. Footprint filtering bounds distant subpixel sparkle.
  let along=dot(p,vec2<f32>(-w.shore.y,w.shore.x));
  let coarse=water_noise(vec2<f32>(along/w.shore.w*0.8,time*0.025));
  let fine=water_noise(p*1.35+vec2<f32>(time*0.09,-time*0.13));
  let cells=water_noise(p*3.8+vec2<f32>(-time*0.12,time*0.08));
  let lace=mix(0.56,smoothstep(0.30,0.68,fine*0.65+cells*0.35),1.0-smoothstep(0.3,1.8,footprint));
  var coverage=contact*lace;
  for(var i=0u;i<2u;i+=1u) {
    let phase=fract(time*(0.105+f32(i)*0.013)+f32(i)*0.47+coarse*0.22);
    let front=w.shore.w*(1.0-phase);
    let edge=distance-front+(coarse-0.5)*w.shore.w*0.17+(fine-0.5)*w.shore.w*0.055;
    let width=max(w.shore.w*(0.025+phase*0.045),footprint*0.6);
    let crest=1.0-smoothstep(width*0.1,width,abs(edge));
    let trailing=exp(-max(edge,0.0)/max(w.shore.w*0.16,0.1))*smoothstep(0.0,width,edge)*0.25;
    let life=smoothstep(0.0,0.12,phase)*(1.0-smoothstep(0.78,1.0,phase));
    let broken=smoothstep(0.23,0.64,water_noise(vec2<f32>(along*0.43+f32(i)*7.1,time*0.17)));
    coverage+=(crest+trailing)*life*(0.25+0.75*broken)*lace;
  }
  let wet_edge=(1.0-smoothstep(0.0,w.shore.w*0.10,max(distance,0.0)))*0.12*lace;
  let shore_mask=smoothstep(-max(footprint,0.04),0.0,distance)*(1.0-smoothstep(w.shore.w,w.shore.w+max(footprint,0.04),distance));
  coverage=clamp((coverage+wet_edge)*w.deep.w,0.0,1.0);
  var foam_light=diffuse_fill*scene.light_color.rgb;if(environment.rotation_enabled.z>0.5){foam_light=diffuse_fill;}
  if(ocean){foam_light+=irradiance*max(dot(macro_normal,light),0.)/3.14159265;}
  let foam=select(vec3<f32>(0.78,0.88,0.86),vec3<f32>(0.84,0.89,0.88),ocean)*foam_light;
  var total_foam=coverage*shore_mask+interaction.z;
  if(ocean){
    let shoreward=-(w.shore.x*axis_x+w.shore.y*axis_z);
    let breaking_face=smoothstep(-0.13,0.19,dot(macro_normal,shoreward));
    let crest=smoothstep(.22,.46,relative_height)*breaking_face*smoothstep(0.15,0.55,w.motion.z);
    let foam_return=input.coastal_response.x;
    if(crest+contact+foam_return>0.001){
      let film=crest_froth(along,distance,time,w.motion.x,footprint);
      let wash=contact*(.35+.65*breaking_face)*(.60+.40*smoothstep(-.3,.32,relative_height));
      let streak=water_noise(p*1.9+vec2(.32,-.56)*time+2.4*film);
      total_foam+=w.deep.w*(crest*1.28*wind_gain*film+wash*(.20+1.65*film)
        +foam_return*(.19+1.42*film+.57*smoothstep(.39,.73,streak)));
    }
  }
  water=mix(water,foam,clamp(total_foam,0.0,1.0));
  if(ocean && environment.sky.zenith.w>.5){
    // At long range the same coastal air veil covers both wave troughs and glints.
    let range_m=length(scene.camera_position.xyz-input.world_position);
    let haze=(1.-exp(-max(0.,range_m-35.)*(.0011+.0018*environment.sky.weather.y)))*.72;
    let looking=normalize(vec3<f32>(-v.x,.012,-v.z));
    var air=environment.sky;air.sun_color.w=0.;air.weather.x=0.;
    water=mix(water,day_sky_radiance(air,looking,.24)*environment.tint_intensity.w,haze);
  }
  return vec4<f32>(water,1.0);
}
