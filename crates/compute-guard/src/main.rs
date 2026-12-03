//! Holds the only handle to a kill-on-close job outside the guarded process.
//! The parent must await READY before starting any computation children.
//! An optional external owner also ends the job, without relying on parent JS dispatch.
use std::io;

#[cfg(windows)]
#[allow(unsafe_code)]
mod windows {
    use std::io::{self, Write};
    use std::mem::{size_of, zeroed};
    use std::ptr::null;
    use windows_sys::Win32::Foundation::{CloseHandle, HANDLE, WAIT_OBJECT_0};
    use windows_sys::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
        JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JobObjectExtendedLimitInformation,
        SetInformationJobObject,
    };
    use windows_sys::Win32::System::Threading::{
        INFINITE, OpenProcess, PROCESS_SET_QUOTA, PROCESS_TERMINATE, SYNCHRONIZATION_SYNCHRONIZE,
        WaitForMultipleObjects, WaitForSingleObject,
    };

    #[derive(Debug)]
    struct Handle(HANDLE);
    impl Drop for Handle {
        fn drop(&mut self) {
            // SAFETY: each non-null owned handle is created once and closed once.
            unsafe { CloseHandle(self.0) };
        }
    }
    fn owned(handle: HANDLE) -> io::Result<Handle> {
        if handle.is_null() {
            Err(io::Error::last_os_error())
        } else {
            Ok(Handle(handle))
        }
    }

    pub fn guard(pid: u32, owner_pid: Option<u32>) -> io::Result<()> {
        // SAFETY: null security/name pointers create a private non-inheritable job;
        // all handles below stay alive for every API call that uses them.
        let parent = owned(unsafe {
            OpenProcess(
                PROCESS_SET_QUOTA | PROCESS_TERMINATE | SYNCHRONIZATION_SYNCHRONIZE,
                0,
                pid,
            )
        })?;
        // Open a process handle before READY, so PID reuse cannot change the owner.
        let owner = owner_pid
            .map(|owner_pid| {
                // SAFETY: this handle is used only to wait for the supplied owner's exit.
                owned(unsafe { OpenProcess(SYNCHRONIZATION_SYNCHRONIZE, 0, owner_pid) })
            })
            .transpose()?;
        let job = owned(unsafe { CreateJobObjectW(null(), null()) })?;
        // SAFETY: this Windows POD structure permits zero-initialization.
        let mut limits: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = unsafe { zeroed() };
        limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        // SAFETY: pointer and size describe exactly the initialized limits structure.
        if unsafe {
            SetInformationJobObject(
                job.0,
                JobObjectExtendedLimitInformation,
                (&raw const limits).cast(),
                size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            )
        } == 0
        {
            return Err(io::Error::last_os_error());
        }
        // The guard was spawned before assignment, so it is outside this new job.
        // SAFETY: OpenProcess requested both required assignment rights.
        if unsafe { AssignProcessToJobObject(job.0, parent.0) } == 0 {
            return Err(io::Error::last_os_error());
        }
        println!("READY");
        io::stdout().flush()?;
        let wait_result = if let Some(owner) = &owner {
            let handles = [parent.0, owner.0];
            // SAFETY: both owned handles remain alive and have SYNCHRONIZE rights.
            unsafe { WaitForMultipleObjects(2, handles.as_ptr(), 0, INFINITE) }
        } else {
            // SAFETY: parent is an open process handle with SYNCHRONIZE rights.
            unsafe { WaitForSingleObject(parent.0, INFINITE) }
        };
        if wait_result != WAIT_OBJECT_0 && !(owner.is_some() && wait_result == WAIT_OBJECT_0 + 1) {
            return Err(io::Error::last_os_error());
        }
        // Dropping the sole job handle terminates any descendants still running.
        drop(job);
        drop(parent);
        Ok(())
    }
}

fn parse_args(args: &[String], self_pid: u32) -> io::Result<(u32, Option<u32>)> {
    if !matches!(args.len(), 2 | 4)
        || args[0] != "--parent"
        || (args.len() == 4 && args[2] != "--owner")
    {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "Expected --parent PID [--owner PID]",
        ));
    }
    let pid = args[1]
        .parse::<u32>()
        .ok()
        .filter(|pid| *pid > 0 && *pid != self_pid)
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "Invalid parent PID"))?;
    let owner = if args.len() == 4 {
        Some(
            args[3]
                .parse::<u32>()
                .ok()
                .filter(|owner| *owner > 0 && *owner != self_pid && *owner != pid)
                .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "Invalid owner PID"))?,
        )
    } else {
        None
    };
    Ok((pid, owner))
}

fn main() -> io::Result<()> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let (pid, owner) = parse_args(&args, std::process::id())?;
    #[cfg(windows)]
    return windows::guard(pid, owner);
    #[cfg(not(windows))]
    {
        let _ = (pid, owner);
        Err(io::Error::new(
            io::ErrorKind::Unsupported,
            "Windows Job Object guard requires Windows",
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::parse_args;

    fn parse(args: &[&str]) -> std::io::Result<(u32, Option<u32>)> {
        parse_args(
            &args.iter().map(|s| (*s).to_owned()).collect::<Vec<_>>(),
            30,
        )
    }

    #[test]
    fn preserves_parent_only_and_accepts_distinct_owner() {
        assert_eq!(parse(&["--parent", "10"]).unwrap(), (10, None));
        assert_eq!(
            parse(&["--parent", "10", "--owner", "20"]).unwrap(),
            (10, Some(20))
        );
    }

    #[test]
    fn rejects_invalid_process_identities_and_shapes() {
        for args in [
            vec![],
            vec!["--parent"],
            vec!["--parent", "0"],
            vec!["--parent", "30"],
            vec!["--parent", "10", "--owner", "0"],
            vec!["--parent", "10", "--owner", "10"],
            vec!["--parent", "10", "--owner", "30"],
            vec!["--parent", "10", "--other", "20"],
            vec!["--parent", "10", "--owner", "NaN"],
            vec!["--parent", "10", "--owner", "20", "extra"],
        ] {
            assert!(parse(&args).is_err(), "{args:?}");
        }
    }
}
