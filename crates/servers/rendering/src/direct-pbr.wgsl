// Direct-light GGX/Smith/Schlick. Environment reflection is a separate path.
fn pbr_direct(base:vec3<f32>,n:vec3<f32>,v:vec3<f32>,l:vec3<f32>,metal:f32,roughness:f32)->vec3<f32>{
  return direct_interface(base,metal,mix(vec3<f32>(0.04),base,metal),n,v,l,roughness);
}
fn direct_interface(base:vec3<f32>,metal:f32,f0:vec3<f32>,n:vec3<f32>,v:vec3<f32>,l:vec3<f32>,roughness:f32)->vec3<f32>{
  let nl=max(dot(n,l),0.0);let nv=max(dot(n,v),0.0);
  if(nl<=0.0||nv<=0.0){return vec3<f32>(0.0);}
  let half_vector=l+v;let h=half_vector/max(length(half_vector),0.000001);
  let nh=clamp(dot(n,h),0.0,1.0);let vh=clamp(dot(v,h),0.0,1.0);
  let a=max(roughness*roughness,0.002);let a2=a*a;
  let denominator=nh*nh*(a2-1.0)+1.0;
  let d=a2/(3.141592653589793*denominator*denominator);
  let visibility=0.5/max(nl*sqrt(nv*nv*(1.0-a2)+a2)+nv*sqrt(nl*nl*(1.0-a2)+a2),0.000001);
  let f=f0+(vec3<f32>(1.0)-f0)*pow(1.0-vh,5.0);
  return ((vec3<f32>(1.0)-f)*base*(1.0-metal)/3.141592653589793+f*d*visibility)*nl;
}
