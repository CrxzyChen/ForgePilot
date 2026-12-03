//! Window requests express dimensions and activation without a native handle.
#[derive(Clone, Copy, Debug)]
pub struct WindowRequest<'a> {
    pub title: &'a str,
    pub logical_size: [f64; 2],
    pub minimum_logical_size: [f64; 2],
    /// Optional explicit pixel extents, independent of the monitor chosen by the OS.
    pub physical_size: Option<Size>,
    pub minimum_physical_size: Option<Size>,
    pub activate: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Size {
    pub width: u32,
    pub height: u32,
}

/// Internal window-port/1; identities are process-local, never persisted in World.
pub const CONTRACT: u32 = 1;
#[derive(Clone,Copy,Debug,PartialEq,Eq,Hash)] pub struct WindowId(pub u64);
#[derive(Clone,Copy,Debug,PartialEq,Eq,Hash)] pub struct MonitorId(pub u64);
#[derive(Clone,Debug,PartialEq)] pub struct Monitor { pub id:MonitorId, pub name:Option<String>, pub position:[i32;2], pub size:Size, pub scale:f64, pub refresh_millihertz:Option<u32> }
#[derive(Clone,Copy,Debug,PartialEq)] pub struct Display { pub window:WindowId, pub monitor:Option<MonitorId>, pub size:Size, pub scale:f64, pub generation:u64 }
#[derive(Clone,Copy,Debug,PartialEq,Eq)] pub enum Capture { Release, Confined, Locked }
#[derive(Clone,Copy,Debug,PartialEq,Eq)] pub enum Error { Unsupported, Unavailable, InvalidRequest, Limit, InvalidText }
impl std::fmt::Display for Error { fn fmt(&self,f:&mut std::fmt::Formatter<'_>)->std::fmt::Result {write!(f,"PLATFORM_WINDOW_{self:?}")} }
#[derive(Clone,Copy,Debug,PartialEq,Eq)] pub struct Capabilities { pub multi_window:bool, pub ime:bool, pub clipboard:bool }
impl Capabilities { pub fn admit_windows(self,count:usize)->Result<(),Error> { if !(1..=8).contains(&count) { Err(Error::InvalidRequest) } else if count>1 && !self.multi_window {Err(Error::Unsupported)} else {Ok(())} } }
