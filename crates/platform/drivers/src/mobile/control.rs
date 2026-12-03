//! Opt-in development transport: one bounded inbox/outbox in app-private data.
//! The control thread waits here; the window thread never polls the filesystem.
use super::Error;
use std::{fs,io::{Read,Write},path::PathBuf,sync::{Mutex,Condvar},time::Duration};
pub struct Frames { root:PathBuf, closed:Mutex<bool>, changed:Condvar }
impl Frames {
    pub fn open() -> Result<Self,Error> {
        if !super::supported() {return Err(Error::Unsupported);}
        let root=super::roots()?.data.join("host-control");
        fs::create_dir_all(&root).map_err(|_|Error::PermissionDenied)?;
        if fs::symlink_metadata(&root).map_err(|_|Error::InvalidPath)?.file_type().is_symlink(){return Err(Error::InvalidPath);}
        Ok(Self{root,closed:Mutex::new(false),changed:Condvar::new()})
    }
    pub fn read(&self) -> Result<Option<Vec<u8>>,Error> {
        loop {
            if *self.closed.lock().map_err(|_|Error::Closed)? {return Ok(None);}
            let path=self.root.join("request.json");
            match fs::symlink_metadata(&path) {
                Ok(info)=>{
                    if !info.is_file() || info.file_type().is_symlink() || info.len()>4096 {return Err(Error::InvalidPackage);}
                    let mut bytes=Vec::new();fs::File::open(&path).map_err(|_|Error::InvalidPath)?.take(4097).read_to_end(&mut bytes).map_err(|_|Error::InvalidPackage)?;
                    if bytes.len()>4096 {return Err(Error::PackageCapacity);}
                    fs::remove_file(path).map_err(|_|Error::PermissionDenied)?;return Ok(Some(bytes));
                }
                Err(e) if e.kind()==std::io::ErrorKind::NotFound=>{},
                Err(_)=>return Err(Error::InvalidPath),
            }
            let guard=self.closed.lock().map_err(|_|Error::Closed)?;
            let _guard=self.changed.wait_timeout_while(guard,Duration::from_millis(50),|closed|!*closed).map_err(|_|Error::Closed)?;
        }
    }
    pub fn write(&self,bytes:&[u8]) -> Result<(),Error> {
        if bytes.len()>8192 {return Err(Error::PackageCapacity);}
        let destination=self.root.join("reply.json");
        if destination.try_exists().map_err(|_|Error::InvalidPath)? {return Err(Error::EventCapacity);}
        let temporary=self.root.join("reply.pending");
        let mut output=fs::OpenOptions::new().write(true).create_new(true).open(&temporary).map_err(|_|Error::PermissionDenied)?;
        output.write_all(bytes).and_then(|_|output.sync_all()).map_err(|_|Error::PermissionDenied)?;drop(output);
        fs::rename(temporary,destination).map_err(|_|Error::PermissionDenied)
    }
    pub fn close(&self) {if let Ok(mut closed)=self.closed.lock(){*closed=true;self.changed.notify_all();}}
}
impl Drop for Frames {fn drop(&mut self){self.close();}}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc,mpsc,atomic::Ordering};
    fn endpoint() -> Frames {
        let root=std::env::temp_dir().join(format!("aigame-mobile-frames-{}-{}",std::process::id(),crate::files::SERIAL.fetch_add(1,Ordering::Relaxed)));
        fs::create_dir(&root).unwrap();Frames{root,closed:Mutex::new(false),changed:Condvar::new()}
    }
    #[test]
    fn private_frames_preserve_unread_reply_and_reject_oversized_input_without_consuming() {
        let frames=endpoint();frames.write(b"first").unwrap();
        assert_eq!(frames.write(b"second"),Err(Error::EventCapacity));
        assert_eq!(fs::read(frames.root.join("reply.json")).unwrap(),b"first");
        assert!(!frames.root.join("reply.pending").exists());
        assert_eq!(frames.write(&vec![0;8193]),Err(Error::PackageCapacity));
        fs::write(frames.root.join("request.json"),vec![0;4097]).unwrap();
        assert_eq!(frames.read(),Err(Error::InvalidPackage));
        assert_eq!(fs::metadata(frames.root.join("request.json")).unwrap().len(),4097);
        fs::remove_dir_all(&frames.root).unwrap();
    }
    #[test]
    fn private_frames_close_wakes_reader_and_never_consumes_a_late_request() {
        let frames=Arc::new(endpoint());let reader=frames.clone();let (tx,rx)=mpsc::channel();
        let thread=std::thread::spawn(move||tx.send(reader.read()).unwrap());
        frames.close();assert_eq!(rx.recv_timeout(Duration::from_secs(2)).unwrap(),Ok(None));thread.join().unwrap();
        fs::write(frames.root.join("request.json"),b"late").unwrap();assert_eq!(frames.read(),Ok(None));
        assert_eq!(fs::read(frames.root.join("request.json")).unwrap(),b"late");
        fs::remove_dir_all(&frames.root).unwrap();
    }
    #[test]
    fn private_frames_accept_full_sized_bytes_once_without_domain_decoding() {
        let frames=endpoint();let bytes=vec![0xff;4096];
        fs::write(frames.root.join("request.json"),&bytes).unwrap();assert_eq!(frames.read().unwrap(),Some(bytes));
        assert!(!frames.root.join("request.json").exists());
        frames.write(&vec![0xff;8192]).unwrap();assert_eq!(fs::metadata(frames.root.join("reply.json")).unwrap().len(),8192);
        fs::remove_dir_all(&frames.root).unwrap();
    }
}
