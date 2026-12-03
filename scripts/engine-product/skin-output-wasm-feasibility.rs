#![no_std]
use core::{panic::PanicInfo, slice};
#[panic_handler]
fn panic(_: &PanicInfo) -> ! { core::arch::wasm32::unreachable() }
fn minimum(a:f64,b:f64)->f64 {
 if a.is_nan() || b.is_nan() { f64::NAN }
 else if a==0.0 && b==0.0 { if a.is_sign_negative() || b.is_sign_negative() {-0.0} else {0.0} }
 else if a<b {a} else {b}
}
fn maximum(a:f64,b:f64)->f64 {
 if a.is_nan() || b.is_nan() { f64::NAN }
 else if a==0.0 && b==0.0 { if a.is_sign_negative() && b.is_sign_negative() {-0.0} else {0.0} }
 else if a>b {a} else {b}
}
/// Internal detached scratch only. JS admission bounds the memory region and lane
/// ranges before calling. Return codes retain the JS kernel's three error classes.
#[no_mangle]
pub unsafe extern "C" fn validate(ptr:u32,start:u32,end:u32,morph:u32,bounds:u32)->u32 {
 let data=slice::from_raw_parts(ptr as *const f32,end as usize);
 let bound=slice::from_raw_parts_mut(bounds as *mut f64,6);
 let mut lo=[bound[0],bound[1],bound[2]];
 let mut hi=[bound[3],bound[4],bound[5]];
 let mut error=0;
 let mut i=start as usize;
 while i < end as usize {
  if data[i+7]!=1.0 { error=1;break; }
  let p=[data[i] as f64,data[i+1] as f64,data[i+2] as f64];
  if morph!=0 {
   let (pw,nx,ny,nz,nw)=(data[i+3] as f64,data[i+4] as f64,data[i+5] as f64,data[i+6] as f64,data[i+7] as f64);
   let (tx,ty,tz,tw)=(data[i+8] as f64,data[i+9] as f64,data[i+10] as f64,data[i+11] as f64);
   let (ox,oy,oz,ow)=(data[i+12] as f64,data[i+13] as f64,data[i+14] as f64,data[i+15] as f64);
   #[cfg(target_feature="simd128")]
   let finite={
    use core::arch::wasm32::*;
    let maximum=f32x4_splat(f32::MAX);let mut mask=i32x4_splat(-1);
    for lane in [0,4,8,12] {mask=v128_and(mask,f32x4_le(f32x4_abs(v128_load(data.as_ptr().add(i+lane) as *const v128)),maximum));}
    i32x4_all_true(mask)
   };
   #[cfg(not(target_feature="simd128"))]
   let finite=(p[0]+p[1]+p[2]+pw+nx+ny+nz+nw+tx+ty+tz+tw+ox+oy+oz+ow).is_finite();
   if !finite
    || (nx*nx+ny*ny+nz*nz-1.0).abs()>1e-3
    || (tx*tx+ty*ty+tz*tz-1.0).abs()>1e-3
    || (ox*ox+oy*oy+oz*oz-1.0).abs()>1e-3
    || (nx*tx+ny*ty+nz*tz).abs()>1e-3 || tw.abs()!=1.0 { error=2;break; }
  }
  for axis in 0..3 {
   if !p[axis].is_finite() {error=3;break;}
   lo[axis]=minimum(lo[axis],p[axis]);hi[axis]=maximum(hi[axis],p[axis]);
  }
  if error!=0 {break;}
  i+=16;
 }
 bound[..3].copy_from_slice(&lo);bound[3..].copy_from_slice(&hi);error
}

/// Host-owned descriptors are validated before entry. Stop at the first failed
/// segment; its partial bounds remain available, and later segments are untouched.
#[no_mangle]
pub unsafe extern "C" fn validate_batch(ptr:u32,descriptors:u32,count:u32)->u32 {
 let rows=slice::from_raw_parts(descriptors as *const u32,count as usize*4);
 for i in 0..count as usize {
  let row=&rows[i*4..i*4+4];
  let error=validate(ptr,row[0],row[1],row[2],row[3]);
  if error!=0 { return (error<<16)|(i as u32+1); }
 }
 0
}
