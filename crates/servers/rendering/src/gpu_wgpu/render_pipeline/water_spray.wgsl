struct SprayVertex {
  @builtin(position) clip:vec4<f32>,
  @location(0) uv:vec2<f32>,
  @location(1) @interpolate(flat) appearance:vec4<f32>,
  @location(2) @interpolate(flat) light:vec3<f32>,
}
fn spray_hash(key:u32)->f32 {
  var bits=key^(key>>16u);
  bits*=0x7feb352du;bits=(bits^(bits>>15u))*0x846ca68bu;
  return f32((bits^(bits>>16u))>>8u)/16777216.;
}
fn section_reach(direction:vec2<f32>,rock:WaterObstacle)->f32 {
  let axial=abs(vec2(dot(direction,rock.axes.xy),dot(direction,rock.axes.zw)));
  let diagonal=vec2(dot(direction,rock.diagonals.xy),dot(direction,rock.diagonals.zw));
  let limit=select(-rock.limits.xz,rock.limits.yw,diagonal>=vec2(0.));
  let a=rock.half_size.xy/max(axial,vec2(.0001));
  let b=limit/max(abs(diagonal),vec2(.0001));
  return max(0.,min(min(a.x,a.y),min(b.x,b.y)));
}
@vertex fn spray_vertex(@builtin(vertex_index) vi:u32,@builtin(instance_index) id:u32)->SprayVertex {
  var out:SprayVertex;
  out.clip=vec4(2.,2.,2.,1.);
  let index=id/SLOTS;
  let w=water_scene.surfaces[index];
  if(w.motion.y<=0.){return out;}
  let rock=water_scene.obstacles[index];
  let distance_to_eye=length(rock.center.xy-scene.camera_position.xz);
  if(distance_to_eye>64.+rock.center.z){return out;}
  let slot=id%SLOTS;
  let seed=bitcast<u32>(rock.center.x)*1973u+bitcast<u32>(rock.center.y)*9277u;
  let group=seed+(slot/8u)*7919u;
  let lane=slot%8u;
  let now=scene.ambient_and_intensity.z;
  // Neighboring drops break off the same small sheet over about 0.1 seconds.
  // The slot only proposes a birth time. A rising incident crest must supply
  // the impulse at that exact contact and time, including after a seek or pause.
  let period=1.60;
  let phase=spray_hash(group+7u)+.074*spray_hash(slot+seed+1u);
  let cycle=floor(now/period+phase);
  let birth=(cycle-phase)*period;
  let age=now-birth;
  if(birth<0. || age>1.42){return out;}
  let batch=group+u32(cycle)*2246822519u;
  let key=batch+lane*374761393u;
  let heading=w.motion.zw;
  let tangent=vec2(-heading.y,heading.x);
  let angle=(spray_hash(batch+3u)-.5)*2.35+(spray_hash(key+17u)-.5)*.19;
  let outward=-heading*cos(angle)+tangent*sin(angle);
  let reach=section_reach(outward,rock);
  let contact=rock.center.xy+outward*(reach+.045);
  let p=vec2(dot(w.local_x.xy,contact)+w.local_x.z,dot(w.local_z.xy,contact)+w.local_z.z);
  if(any(p<w.bounds.xy)||any(p>w.bounds.zw)){return out;}
  let along=-w.shore.xy;
  let wave_dir=normalize(along+.48*vec2(-along.y,along.x));
  let scale=w.local_x.w;
  let t=birth*w.local_z.w;
  let wave=incident_at(p,t,along,wave_dir,scale).height;
  let previous=incident_at(p,t-.095*w.local_z.w,along,wave_dir,scale).height;
  let gain=w.motion.x*wind_swell_gain()*min(4.,scale)*shoaling(p,w.shore,scale);
  let impact=crest_impact(wave);
  let face=max(0.,-dot(heading,outward));
  let wall=smoothstep(.12,1.15,rock.center.z)*smoothstep(.025,.035+.33*gain,rock.center.w);
  let rise=(wave-previous)*gain/.095;
  let impulse=wall*w.motion.y*face*impact*smoothstep(.045,.43,wave*gain)*smoothstep(-.24,.38,rise);
  if(impulse<.095+.18*spray_hash(key+1u)){return out;}
  let lift=sqrt(2.*9.81*min(1.50,gain*(.16+.96*impulse)));
  let up=lift*(.51+.54*spray_hash(key+2u));
  let spread=spray_hash(key+9u)*2.-1.;
  let air=select(vec2(0.),environment.sky.wind.xy,environment.sky.zenith.w>1.5);
  let sheet=lane<2u;
  let mist=lane==2u || lane==3u;
  if(sheet && age>.32){return out;}
  let drift=air*select(.16,.37,mist);
  let launch=outward*(.13+.32*spray_hash(key+5u))*lift+tangent*spread*.39*lift;
  let drag=select(.65,2.25,mist);
  let decay=exp(-drag*age);
  let pos=contact+drift*age+(launch-drift)*(1.-decay)/drag;
  let base=water_scene.plane.x+gain*(wave*(1.+.90*face*wall)+.42*impact*wall*face);
  let height=base+up*age-4.905*age*age;
  if(height<water_scene.plane.x-.12){return out;}
  let center=vec3(pos.x,height,pos.y);
  let velocity=drift+(launch-drift)*decay;
  let direction=vec3(velocity.x,up-9.81*age,velocity.y);
  let view=normalize(scene.camera_position.xyz-center);
  let cross_axis=cross(direction,view);
  var right=cross_axis/max(.0001,length(cross_axis));
  if(dot(cross_axis,cross_axis)<.0001){right=normalize(cross(select(vec3(0.,1.,0.),vec3(1.,0.,0.),abs(view.y)>.95),view));}
  let long_axis=normalize(cross(view,right));
  let corners=array<vec2<f32>,6>(vec2(-1.,-1.),vec2(1.,-1.),vec2(-1.,1.),vec2(-1.,1.),vec2(1.,-1.),vec2(1.,1.));
  let uv=corners[vi];
  let visibility=1.-smoothstep(36.,64.,distance_to_eye);
  let size=select(.009+.019*pow(spray_hash(key+8u),2.),.055+.085*age+.035*spray_hash(key+8u),mist);
  let stretch=select(size+.0075*length(direction),size*(1.18+.38*age),mist);
  var world=center+uv.x*size*right+uv.y*stretch*long_axis;
  if(sheet){
    // The leading edge pulls a short sheet of water out of the impact.
    // Trace its tail along the same ballistic arc, then taper and tear it.
    let path_age=mix(max(0.,age-.15),age,uv.y*.5+.5);
    let trace=contact+drift*path_age+(launch-drift)*(1.-exp(-drag*path_age))/drag;
    let radius=(.047+.069*spray_hash(key+23u))*(1.-.43*uv.y);
    world=vec3(trace.x,base+up*path_age-4.905*path_age*path_age,trace.y)+uv.x*radius*right;
  }
  out.clip=scene.view_projection*vec4(world,1.);
  out.uv=uv;
  let fade=smoothstep(0.,.032,age)*select(1.-smoothstep(.73,1.28,age),1.-smoothstep(.16,.32,age),sheet)*visibility;
  out.appearance=vec4(fade*impulse,select(select(0.,1.,mist),2.,sheet),spray_hash(key+21u),age);
  let ambient=select(vec3(scene.ambient_and_intensity.x),environment.sky.horizon.rgb,
    environment.sky.zenith.w>.5);
  let forward=pow(clamp(dot(-view,-scene.light_direction.xyz),0.,1.),4.);
  out.light=ambient*.88+scene.light_color.rgb*scene.ambient_and_intensity.y*(.35+.43*forward);
  return out;
}
@fragment fn spray_fragment(v:SprayVertex)->@location(0) vec4<f32> {
  let p=v.uv;
  let r=dot(p,p);
  let fine=1.-smoothstep(.18,1.,r);
  let seed=v.appearance.z*15.;
  let grain=sky_noise(p*4.+seed)*.65+sky_noise(p*9.1-seed)*.35;
  let veil=(1.-smoothstep(.05,1.,r)) * smoothstep(.23,.75,grain);
  let strands=sky_noise(vec2(p.x*5.2,p.y*1.6)+seed)+.24*sky_noise(p*8.-seed);
  let torn=(1.-smoothstep(.30,.96,abs(p.x)))*(1.-smoothstep(.62,1.,abs(p.y)))
    *smoothstep(.26+v.appearance.w*.75,.74,strands);
  let alpha=v.appearance.x*select(mix(.79*fine,.48*veil,min(1.,v.appearance.y)),.72*torn,v.appearance.y>1.5);
  return vec4(v.light*(.86+.14*fine),alpha);
}
