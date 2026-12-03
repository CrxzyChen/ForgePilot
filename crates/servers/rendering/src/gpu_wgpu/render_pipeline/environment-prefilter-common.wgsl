const PI:f32=3.141592653589793;
fn sequence(i:u32)->vec2<f32>{return vec2(f32(i)/f32(bake.samples),f32(reverseBits(i))*2.3283064365386963e-10);}
fn frame(n:vec3<f32>,v:vec3<f32>)->vec3<f32>{
 let up=select(vec3(0.,0.,1.),vec3(1.,0.,0.),abs(n.z)>0.999);
 let t=normalize(cross(up,n));return t*v.x+cross(n,t)*v.y+n*v.z;
}
fn ggx(x:vec2<f32>,rough:f32,n:vec3<f32>)->vec3<f32>{
 let a=max(rough*rough,0.002);let c=sqrt((1.-x.y)/(1.+(a*a-1.)*x.y));let s=sqrt(max(1.-c*c,0.));let phi=2.*PI*x.x;
 return frame(n,vec3(s*cos(phi),s*sin(phi),c));
}
fn face_direction(p:vec2<f32>,face:u32)->vec3<f32>{
 var d=vec3(0.);switch face {case 0u:{d=vec3(1.,-p.y,-p.x);}case 1u:{d=vec3(-1.,-p.y,p.x);}case 2u:{d=vec3(p.x,1.,p.y);}case 3u:{d=vec3(p.x,-1.,-p.y);}case 4u:{d=vec3(p.x,-p.y,1.);}default:{d=vec3(-p.x,-p.y,-1.);}}
 return normalize(d);
}
