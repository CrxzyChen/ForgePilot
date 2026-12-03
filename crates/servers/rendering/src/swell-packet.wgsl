struct SwellPacket { elevation:vec3<f32>, orbit:vec3<f32> }
fn swell_packet(position:vec2<f32>, time:f32, direction:vec2<f32>, length_m:f32,
    amplitude:f32, offset:f32)->SwellPacket {
  let along=normalize(direction);
  let across=vec2<f32>(-along.y,along.x);
  let k=6.2831853/length_m;
  let omega=sqrt(9.81*k);
  let bend=dot(position,across)*k*0.38+offset-time*omega*0.13;
  let phase=dot(position,along)*k-time*omega+offset+0.65*sin(bend);
  let phase_gradient=k*(along+across*0.247*cos(bend));
  let group_axis=along*0.24+across*0.31;
  let group=dot(position,group_axis)*k-time*omega*0.12+offset;
  let envelope=0.67+0.33*cos(group);
  let shape=sin(phase)-0.13*cos(2.0*phase);
  let envelope_gradient=-0.33*sin(group)*k*group_axis;
  let gradient=envelope*(cos(phase)+0.26*sin(2.0*phase))*phase_gradient+envelope_gradient*shape;
  let orbit_gradient=envelope_gradient*cos(phase)-envelope*sin(phase)*phase_gradient;
  return SwellPacket(amplitude*vec3<f32>(envelope*shape,gradient),
    amplitude*vec3<f32>(envelope*cos(phase),orbit_gradient));
}

