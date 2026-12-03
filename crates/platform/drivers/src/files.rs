//! Native file operations. Storage names, envelopes and error codes stay above.
use ai_game_platform_api::files::{
    Capabilities, Error, ErrorKind, Files, Hooks, Metadata, ReadStream, ReplaceCause,
    ReplaceFailure, Result, Stage,
};
use std::{
    fs::{self, OpenOptions},
    io::{Read, Seek, SeekFrom, Write},
    path::{Path, PathBuf},
    sync::atomic::{AtomicU64, Ordering},
};

pub static SERIAL: AtomicU64 = AtomicU64::new(0);
#[derive(Debug)]
pub struct NativeFiles;
pub type NativePackageFiles = ai_game_platform_api::read_only::ReadOnly<NativeFiles>;

#[derive(Debug)]
pub struct NativeRead(fs::File);
impl Read for NativeRead {
    fn read(&mut self, bytes: &mut [u8]) -> std::io::Result<usize> {
        self.0.read(bytes)
    }
    fn read_exact(&mut self, bytes: &mut [u8]) -> std::io::Result<()> {
        self.0.read_exact(bytes)
    }
    fn read_to_end(&mut self, bytes: &mut Vec<u8>) -> std::io::Result<usize> {
        self.0.read_to_end(bytes)
    }
    fn read_to_string(&mut self, text: &mut String) -> std::io::Result<usize> {
        self.0.read_to_string(text)
    }
}
impl Seek for NativeRead {
    fn seek(&mut self, position: SeekFrom) -> std::io::Result<u64> {
        self.0.seek(position)
    }
}
fn metadata(value: fs::Metadata) -> Metadata {
    #[cfg(windows)]
    let reparse = std::os::windows::fs::MetadataExt::file_attributes(&value) & 0x400 != 0;
    #[cfg(not(windows))]
    let reparse = false;
    Metadata {
        bytes: value.len(),
        file: value.is_file(),
        symlink: value.file_type().is_symlink(),
        reparse,
    }
}
impl ReadStream for NativeRead {
    fn metadata(&self) -> std::io::Result<Metadata> {
        self.0.metadata().map(metadata)
    }
}
impl NativeRead {
    pub fn metadata(&self) -> std::io::Result<Metadata> {
        ReadStream::metadata(self)
    }
}
#[derive(Debug)]
pub struct NativeLease {
    _file: fs::File,
}

/// Cold artifact production only; runtime package selection exposes no writer.
#[derive(Debug)]
pub struct NativeWrite(fs::File);
impl Write for NativeWrite {
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
        self.0.write(bytes)
    }
    fn flush(&mut self) -> std::io::Result<()> {
        self.0.flush()
    }
}
impl NativeWrite {
    pub fn sync_all(&self) -> std::io::Result<()> {
        self.0.sync_all()
    }
}

impl NativeFiles {
    pub fn symlink_metadata(path: &Path) -> std::io::Result<Metadata> {
        fs::symlink_metadata(path).map(metadata)
    }
    pub fn create_new(path: &Path) -> std::io::Result<NativeWrite> {
        OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(path)
            .map(NativeWrite)
    }
    pub fn create_directory(path: &Path) -> std::io::Result<()> {
        fs::create_dir(path)
    }
    pub fn write_artifact(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
        fs::write(path, bytes)
    }
    pub fn rename_artifact(from: &Path, to: &Path) -> std::io::Result<()> {
        fs::rename(from, to)
    }
}

impl Files for NativeFiles {
    type Path = Path;
    type PathBuf = PathBuf;
    type Reader = NativeRead;
    type Lease = NativeLease;
    fn capabilities(_: &Path) -> Capabilities {
        Capabilities {
            readable: true,
            writable: true,
            atomic_replace: true,
            file_sync: true,
            directory_sync: false,
            case_sensitive: None,
        }
    }
    fn metadata(path: &Path) -> std::io::Result<Metadata> {
        fs::metadata(path).map(metadata)
    }
    fn canonicalize(path: &Path) -> std::io::Result<PathBuf> {
        path.canonicalize()
    }
    fn open_read(path: &Path) -> std::io::Result<NativeRead> {
        fs::File::open(path).map(NativeRead)
    }
    fn data_home() -> Option<PathBuf> {
        use ai_game_platform_api::system::System;
        crate::system::NativeSystem::data_home()
    }
    fn lease(root: &Path, path: &Path) -> Result<NativeLease> {
        Self::validate_destination(root, path)?;
        fs::create_dir_all(root).map_err(|e| Error::new(ErrorKind::Write, e))?;
        let file = OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .open(path)
            .map_err(|e| Error::new(ErrorKind::Io, e))?;
        // Rust 1.91's std lock adapter is unavailable on Android. Its private
        // app filesystem supports flock; the open file still owns the lease.
        #[cfg(target_os = "android")]
        rustix::fs::flock(&file, rustix::fs::FlockOperation::NonBlockingLockExclusive)
            .map_err(|e| Error::new(ErrorKind::Busy, e))?;
        #[cfg(not(target_os = "android"))]
        file.try_lock()
            .map_err(|e| Error::new(ErrorKind::Busy, e))?;
        Ok(NativeLease { _file: file })
    }
    fn files(root: &Path) -> Result<Vec<PathBuf>> {
        Self::validate_destination(root, &root.join(".validation"))?;
        match fs::read_dir(root) {
            Ok(entries) => entries
                .map(|e| {
                    e.map(|e| e.path())
                        .map_err(|e| Error::new(ErrorKind::Io, e))
                })
                .collect(),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Vec::new()),
            Err(e) => Err(Error::new(ErrorKind::Io, e)),
        }
    }
    fn remove(root: &Path, path: &Path, hooks: &impl Hooks) -> Result<()> {
        Self::validate_destination(root, path)?;
        if path.parent() != Some(root) {
            return Err(Error::new(
                ErrorKind::InvalidFile,
                "Removal outside owned directory",
            ));
        }
        hooks
            .check(Stage::Reclaim)
            .map_err(|e| Error::new(ErrorKind::Io, e))?;
        fs::remove_file(path).map_err(|e| Error::new(ErrorKind::Io, e))
    }
    fn validate_destination(root: &Path, path: &Path) -> Result<()> {
        for ancestor in root.ancestors() {
            match fs::symlink_metadata(ancestor) {
                Ok(meta) if meta.file_type().is_symlink() || !meta.is_dir() => {
                    return Err(Error::new(ErrorKind::InvalidDirectory, "Invalid directory"));
                }
                Err(e) if e.kind() != std::io::ErrorKind::NotFound => {
                    return Err(Error::new(ErrorKind::Io, e));
                }
                _ => {}
            }
        }
        match fs::symlink_metadata(path) {
            Ok(meta) if meta.file_type().is_symlink() || !meta.is_file() => {
                return Err(Error::new(ErrorKind::InvalidFile, "Invalid file"));
            }
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => {
                return Err(Error::new(ErrorKind::Io, e));
            }
            _ => {}
        }
        Ok(())
    }
    fn replace<E>(
        root: &Path,
        path: &Path,
        temporary_prefix: &str,
        bytes: &[u8],
        revalidate: impl FnOnce() -> std::result::Result<(), E>,
        hooks: &impl Hooks,
    ) -> std::result::Result<(), ReplaceFailure<E>> {
        hooks.observe(Stage::Open);
        fs::create_dir_all(root).map_err(|e| Error::new(ErrorKind::Write, e))?;
        let temporary = root.join(format!(
            "{temporary_prefix}{}-{}.tmp",
            std::process::id(),
            SERIAL.fetch_add(1, Ordering::Relaxed)
        ));
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temporary)
            .map_err(|e| Error::new(ErrorKind::Write, e))?;
        hooks.observe(Stage::Write);
        let result = (|| {
            if hooks.partial_write_fault() {
                file.write_all(&bytes[..bytes.len() / 2])?;
                return Err(std::io::Error::other("injected partial write"));
            }
            file.write_all(bytes)?;
            hooks.observe(Stage::Sync);
            hooks.check(Stage::Sync)?;
            file.sync_all()
        })();
        hooks.observe(Stage::Rename);
        drop(file);
        let result = result
            .map_err(|e| ReplaceCause::Io(Error::new(ErrorKind::Write, e)))
            .and_then(|()| {
                revalidate().map_err(ReplaceCause::Revalidation)?;
                hooks
                    .check(Stage::Rename)
                    .map_err(|e| ReplaceCause::Io(Error::new(ErrorKind::Write, e)))?;
                fs::rename(&temporary, path)
                    .map_err(|e| ReplaceCause::Io(Error::new(ErrorKind::Write, e)))
            });
        if let Err(cause) = result {
            let cleanup = (|| {
                hooks.check(Stage::Cleanup)?;
                fs::remove_file(&temporary)
            })();
            return Err(ReplaceFailure {
                cause,
                cleanup: cleanup
                    .err()
                    .filter(|e| e.kind() != std::io::ErrorKind::NotFound),
            });
        }
        Ok(())
    }
    fn read(path: &Path, limit: u64) -> Result<Option<Vec<u8>>> {
        let meta = match fs::metadata(path) {
            Ok(meta) => meta,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
            Err(e) => return Err(Error::new(ErrorKind::Io, e)),
        };
        if meta.len() > limit {
            return Err(Error::new(ErrorKind::Limit, "File exceeds byte limit"));
        }
        let file = Self::open_read(path).map_err(|e| Error::new(ErrorKind::Io, e))?;
        let mut bytes = Vec::new();
        file.take(limit.saturating_add(1))
            .read_to_end(&mut bytes)
            .map_err(|e| Error::new(ErrorKind::Io, e))?;
        if bytes.len() as u64 > limit {
            return Err(Error::new(ErrorKind::Limit, "File exceeds byte limit"));
        }
        Ok(Some(bytes))
    }
}
