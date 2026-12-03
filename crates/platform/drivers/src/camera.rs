//! Native camera adapter. Unsafe is confined to the audited bounded C ABI.
use ai_game_platform_api::camera::{Backend,Endpoint,Format,Permit,Stamp,Stream};
#[derive(Default)]
pub struct Cameras {
    #[cfg(windows)] devices:Vec<(String,native::Endpoint)>,
}
pub fn supported()->bool{cfg!(windows)}
pub fn xr_support()->ai_game_platform_api::xr::Support{ai_game_platform_api::xr::Support::unsupported()}
impl Backend for Cameras {
    type Stream=Capture;
    fn inventory(&mut self)->Result<Vec<Endpoint>,String>{
        #[cfg(windows)] {
            use sha2::{Digest,Sha256};
            let native=native::inventory()?;self.devices.clear();let mut result=Vec::with_capacity(native.len());
            for device in native {let id=device.id()?;let key=format!("camera:{:x}",Sha256::digest(id.as_bytes()));
                if self.devices.iter().any(|(k,_)|k==&key){return Err("CAMERA_IDENTITY_AMBIGUOUS".into());}
                result.push(Endpoint{key:key.clone(),label:device.label()?});self.devices.push((key,device));}
            Ok(result)
        }
        #[cfg(not(windows))] {Err("CAMERA_BACKEND_UNSUPPORTED".into())}
    }
    fn open(&mut self,key:&str,format:Format,permit:Permit)->Result<Capture,String>{
        if !permit.live(){return Err("CAMERA_PERMISSION_DENIED".into());}format.validate()?;
        #[cfg(windows)] {
            let (_,device)=self.devices.iter().find(|(k,_)|k==key).ok_or("CAMERA_ENDPOINT_UNKNOWN")?;
            Ok(Capture{native:native::Capture::open(device,format,permit.remaining_ms())?,permit})
        }
        #[cfg(not(windows))] {let _=(key,format,permit);Err("CAMERA_BACKEND_UNSUPPORTED".into())}
    }
}
pub struct Capture {
    #[cfg(windows)] native:native::Capture,
    #[cfg(windows)] permit:Permit,
}
impl Stream for Capture {
    fn poll(&mut self,rgba:&mut[u8])->Result<Option<Stamp>,String>{
        #[cfg(windows)] {if !self.permit.live(){self.native.retire()?;return Err("CAMERA_PERMISSION_DENIED".into());}self.native.poll(rgba)}
        #[cfg(not(windows))] {let _=rgba;Err("CAMERA_BACKEND_UNSUPPORTED".into())}
    }
    fn retire(&mut self)->Result<(),String>{
        #[cfg(windows)] {self.native.retire()}
        #[cfg(not(windows))] {Ok(())}
    }
}
#[cfg(windows)]
mod native {
    use super::{Format,Stamp};
    use std::{ffi::{c_void,CStr},ptr::NonNull};
    #[repr(C)]
    #[derive(Clone)]
    pub struct Endpoint {key:[i8;1024],name:[i8;256]}
    impl Endpoint {
        fn text(bytes:&[i8])->Result<String,String>{let raw:Vec<u8>=bytes.iter().map(|x|*x as u8).collect();let text=CStr::from_bytes_until_nul(&raw).map_err(|_|"CAMERA_IDENTITY_INVALID")?;text.to_str().map(str::to_owned).map_err(|_|"CAMERA_IDENTITY_INVALID".into())}
        pub fn id(&self)->Result<String,String>{Self::text(&self.key)}
        pub fn label(&self)->Result<String,String>{Self::text(&self.name)}
    }
    #[allow(unsafe_code)]
    unsafe extern "C" {
        fn aigame_camera_inventory(endpoints:*mut Endpoint,capacity:u32)->i32;
        fn aigame_camera_open(key:*const i8,width:u32,height:u32,fps:u32,budget_ms:u32,error:*mut i32)->*mut c_void;
        fn aigame_camera_poll(owner:*mut c_void,rgba:*mut u8,length:usize,sequence:*mut u64,timestamp:*mut u64)->i32;
        fn aigame_camera_retire(owner:*mut c_void)->i32;
    }
    fn error(code:i32)->String{match code{-2=>"CAMERA_PERMISSION_DENIED",-3=>"CAMERA_ENDPOINT_UNKNOWN",-4=>"CAMERA_FORMAT_UNSUPPORTED",-5=>"CAMERA_DISCONNECTED",-6=>"CAMERA_RETIRE_TIMEOUT",-7=>"CAMERA_FRAME_INVALID",-8=>"CAMERA_OPEN_TIMEOUT",_=>"CAMERA_NATIVE_FAILURE"}.into()}
    pub fn inventory()->Result<Vec<Endpoint>,String>{
        let mut rows=vec![Endpoint{key:[0;1024],name:[0;256]};16];
        // SAFETY: fixed repr(C) rows, capacity exact, function cannot retain the pointer.
        #[allow(unsafe_code)] let count=unsafe{aigame_camera_inventory(rows.as_mut_ptr(),16)};
        if !(0..=16).contains(&count){return Err(error(count));}rows.truncate(count as usize);Ok(rows)
    }
    pub struct Capture{owner:Option<NonNull<c_void>>,bytes:usize}
    impl Capture {
        pub fn open(device:&Endpoint,format:Format,budget:u32)->Result<Self,String>{
            if budget==0||budget>2000{return Err("CAMERA_PERMISSION_DENIED".into());}let mut code=0;
            // SAFETY: device has validated NUL-terminated keys; bounded dimensions and budget.
            #[allow(unsafe_code)] let owner=unsafe{aigame_camera_open(device.key.as_ptr(),format.width,format.height,format.fps,budget,&mut code)};
            Ok(Self{owner:Some(NonNull::new(owner).ok_or_else(||error(code))?),bytes:format.bytes()})
        }
        pub fn poll(&mut self,rgba:&mut[u8])->Result<Option<Stamp>,String>{
            if rgba.len()!=self.bytes{return Err("CAMERA_FRAME_INVALID".into());}let owner=self.owner.ok_or("CAMERA_RETIRED")?;let(mut sequence,mut timestamp)=(0,0);
            // SAFETY: live owner; destination covers exactly one checked complete frame.
            #[allow(unsafe_code)] let code=unsafe{aigame_camera_poll(owner.as_ptr(),rgba.as_mut_ptr(),rgba.len(),&mut sequence,&mut timestamp)};
            match code{0=>Ok(None),1=>Ok(Some(Stamp{sequence,timestamp_us:timestamp})),_=>Err(error(code))}
        }
        pub fn retire(&mut self)->Result<(),String>{
            if let Some(owner)=self.owner {
                // SAFETY: C deletes the opaque owner only on success; retry retains it on failure.
                #[allow(unsafe_code)] let code=unsafe{aigame_camera_retire(owner.as_ptr())};
                if code!=0{return Err(error(code));}self.owner=None;
            }Ok(())
        }
    }
    impl Drop for Capture {fn drop(&mut self){let _=self.retire();}}
}
