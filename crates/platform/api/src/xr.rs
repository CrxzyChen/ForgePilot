//! XR capability facts; no synthetic tracking is presented as a device.
#[derive(Clone,Copy,Debug,PartialEq,Eq)]
pub enum Availability { Unsupported, RuntimeUnavailable, DeviceUnavailable, Unverified }
#[derive(Clone,Copy,Debug)]
pub struct Support {pub contract:&'static str,pub availability:Availability,pub tracking:bool,pub multiview:bool,pub predicted_display:bool}
impl Support {
    pub const fn unsupported()->Self{Self{contract:"xr-device/1",availability:Availability::Unsupported,tracking:false,multiview:false,predicted_display:false}}
    pub fn require_session(self)->Result<(),String>{Err("XR_BACKEND_UNSUPPORTED".into())}
}
