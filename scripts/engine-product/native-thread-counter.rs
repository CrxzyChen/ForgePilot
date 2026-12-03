//! Isolated diagnostic OS boundary. Not a production dependency or guest capability.
#![deny(unsafe_code)]
pub fn read_current_thread() -> std::io::Result<[u64; 2]> { windows::read() }

#[allow(unsafe_code)]
mod windows {
    use std::io;
    #[repr(C)]
    #[derive(Default)]
    struct FileTime { low: u32, high: u32 }
    impl FileTime {
        fn units(&self) -> u64 { u64::from(self.low) | (u64::from(self.high) << 32) }
    }
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetCurrentThread() -> *mut std::ffi::c_void;
        fn GetThreadTimes(thread: *mut std::ffi::c_void, created: *mut FileTime,
            exited: *mut FileTime, kernel: *mut FileTime, user: *mut FileTime) -> i32;
        fn QueryThreadCycleTime(thread: *mut std::ffi::c_void, cycles: *mut u64) -> i32;
    }
    pub fn read() -> io::Result<[u64; 2]> {
        let (mut created, mut exited, mut kernel, mut user) =
            (FileTime::default(), FileTime::default(), FileTime::default(), FileTime::default());
        let mut cycles = 0;
        // SAFETY: the pseudo handle always identifies this calling thread. Output
        // pointers refer to distinct valid stack values for the entire call. No
        // ownership is acquired; failures are returned before reading outputs.
        unsafe {
            let thread = GetCurrentThread();
            if GetThreadTimes(thread, &mut created, &mut exited, &mut kernel, &mut user) == 0 {
                return Err(io::Error::last_os_error());
            }
            if QueryThreadCycleTime(thread, &mut cycles) == 0 {
                return Err(io::Error::last_os_error());
            }
        }
        Ok([kernel.units() + user.units(), cycles])
    }
}
