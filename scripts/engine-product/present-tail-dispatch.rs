//! Current-thread dispatch profiling only. No PMU or system-wide tracing.
#![allow(unsafe_code)]
use std::{ffi::c_void,marker::PhantomData,rc::Rc};
#[repr(C)]
#[derive(Default,Clone,Copy)]
struct Hardware { kind:u32,reserved:u32,value:u64 }
#[repr(C)]
struct Data { size:u16,version:u8,count:u8,switches:u32,reasons:u64,cycles:u64,
    retries:u32,reserved:u32,hardware:[Hardware;16] }
#[link(name="kernel32")]
unsafe extern "system" {
    fn GetCurrentThread()->*mut c_void;
    fn GetCurrentThreadId()->u32;
    fn EnableThreadProfiling(thread:*mut c_void,flags:u32,counters:u64,handle:*mut *mut c_void)->u32;
    fn ReadThreadProfilingData(handle:*mut c_void,flags:u32,data:*mut Data)->u32;
    fn DisableThreadProfiling(handle:*mut c_void)->u32;
}
pub struct Dispatch { handle:*mut c_void, _thread_bound:PhantomData<Rc<()>> }
pub fn thread_id()->u32 { unsafe {GetCurrentThreadId()} }
impl Dispatch {
    pub fn new()->Result<Self,u32>{
        let mut handle=std::ptr::null_mut();
        // SAFETY: current-thread pseudo handle and a valid output pointer. Zero
        // hardware mask enables dispatch accounting only, never configures PMU.
        let result=unsafe{EnableThreadProfiling(GetCurrentThread(),1,0,&mut handle)};
        if result!=0{return Err(result)}
        Ok(Self{handle,_thread_bound:PhantomData})
    }
    pub fn read(&self)->Result<[u64;4],u32>{
        let mut data=Data{size:std::mem::size_of::<Data>() as u16,version:1,count:0,
            switches:0,reasons:0,cycles:0,retries:0,reserved:0,hardware:[Hardware::default();16]};
        // SAFETY: owned live profiling handle on its creating thread; correctly
        // initialized Windows SDK PERFORMANCE_DATA layout (288 bytes, align 8).
        let result=unsafe{ReadThreadProfilingData(self.handle,1,&mut data)};
        if result!=0{return Err(result)}
        Ok([u64::from(data.switches),data.reasons,data.cycles,u64::from(data.retries)])
    }
    pub fn close(mut self)->u32{
        let result=unsafe{DisableThreadProfiling(self.handle)};
        self.handle=std::ptr::null_mut();result
    }
}
impl Drop for Dispatch {fn drop(&mut self){if !self.handle.is_null(){unsafe{DisableThreadProfiling(self.handle)};}}}
#[cfg(test)]mod tests{
    #[test]fn actual_dispatch_sleep_has_context_switches_and_wait_reason(){
        assert_eq!(std::mem::size_of::<super::Data>(),288);
        let p=super::Dispatch::new().unwrap();let a=p.read().unwrap();
        std::thread::sleep(std::time::Duration::from_millis(20));
        let b=p.read().unwrap();assert!(b[0]>a[0]);assert_ne!(b[1],0);assert!(b[2]>=a[2]);
        assert_eq!(p.close(),0);
    }
}
