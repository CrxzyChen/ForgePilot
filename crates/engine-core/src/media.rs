//! Detached display-only pixels. No serialization, device handles or authoritative time.
use std::sync::Arc;
pub const MAX_WIDTH:u32=1280;
pub const MAX_HEIGHT:u32=720;
pub const MAX_BYTES:usize=1280*720*4;
#[derive(Clone,Copy,Debug,PartialEq,Eq)]
pub enum Origin { Camera, Video }
#[derive(Clone,Debug)]
pub struct Frame { pub generation:u64,pub sequence:u64,pub timestamp_us:u64,pub width:u32,pub height:u32,pub origin:Origin,pub rgba:Arc<[u8]> }
impl Frame {
    pub fn validate(&self)->Result<(),String>{
        if self.generation==0||self.sequence==0||self.width==0||self.height==0||self.width>MAX_WIDTH||self.height>MAX_HEIGHT||self.rgba.len()!=self.width as usize*self.height as usize*4{return Err("MEDIA_FRAME_INVALID".into());}Ok(())
    }
}
