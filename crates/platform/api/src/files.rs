//! Filesystem operations and failure boundaries; no save slots or envelopes.
use std::{
    borrow::Borrow,
    fmt::Debug,
    io,
    ops::Deref,
    path::{Path, PathBuf},
};

/// Provider-owned address, not necessarily an OS path. Joining only composes a
/// key; the provider validates confinement/permissions before accessing bytes.
pub trait Address: ToOwned + Debug + Send + Sync {
    fn join(&self, name: impl AsRef<Path>) -> Self::Owned;
    fn file_name(&self) -> Option<&std::ffi::OsStr>;
}
impl Address for Path {
    fn join(&self, name: impl AsRef<Path>) -> PathBuf {
        Path::join(self, name)
    }
    fn file_name(&self) -> Option<&std::ffi::OsStr> {
        Path::file_name(self)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Capabilities {
    pub readable: bool,
    pub writable: bool,
    pub atomic_replace: bool,
    pub file_sync: bool,
    pub directory_sync: bool,
    pub case_sensitive: Option<bool>,
}
#[derive(Clone, Copy, Debug)]
pub struct Metadata {
    pub bytes: u64,
    pub file: bool,
    pub symlink: bool,
    pub reparse: bool,
}
impl Metadata {
    pub fn len(&self) -> u64 {
        self.bytes
    }
    pub fn is_empty(&self) -> bool {
        self.bytes == 0
    }
    pub fn is_file(&self) -> bool {
        self.file
    }
}
/// Only byte operations and copied metadata escape a driver, never its File.
pub trait ReadStream: io::Read + io::Seek + Send {
    fn metadata(&self) -> io::Result<Metadata>;
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ErrorKind {
    InvalidDirectory,
    InvalidFile,
    Io,
    Write,
    Busy,
    Limit,
    Permission,
    AtomicUnavailable,
    Quota,
}

#[derive(Debug)]
pub struct Error {
    pub kind: ErrorKind,
    pub message: String,
}
impl Error {
    pub fn new(kind: ErrorKind, message: impl ToString) -> Self {
        Self {
            kind,
            message: message.to_string(),
        }
    }
}
pub type Result<T> = std::result::Result<T, Error>;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Stage {
    Open,
    Write,
    Sync,
    Rename,
    Cleanup,
    Reclaim,
}

/// Observation and explicit fault injection stay on the calling owner. Hooks
/// contain no filesystem implementation and never run under a driver lock.
pub trait Hooks {
    fn observe(&self, _stage: Stage) {}
    fn check(&self, _stage: Stage) -> io::Result<()> {
        Ok(())
    }
    fn partial_write_fault(&self) -> bool {
        false
    }
}
impl Hooks for () {}

#[derive(Debug)]
pub enum ReplaceCause<E> {
    Io(Error),
    Revalidation(E),
}
#[derive(Debug)]
pub struct ReplaceFailure<E> {
    pub cause: ReplaceCause<E>,
    pub cleanup: Option<io::Error>,
}
impl<E> From<Error> for ReplaceFailure<E> {
    fn from(error: Error) -> Self {
        Self {
            cause: ReplaceCause::Io(error),
            cleanup: None,
        }
    }
}

/// Synchronous work runs on the existing I/O owner. Generic validation/hooks
/// preserve caller errors and avoid dynamic dispatch or payload serialization.
pub trait Files {
    type Path: Address<Owned = Self::PathBuf> + ?Sized;
    type PathBuf: Clone
        + Debug
        + Send
        + Sync
        + Borrow<Self::Path>
        + Deref<Target = Self::Path>
        + 'static;
    type Reader: ReadStream;
    type Lease: Send;
    fn capabilities(root: &Self::Path) -> Capabilities;
    fn canonicalize(path: &Self::Path) -> io::Result<Self::PathBuf>;
    fn open_read(path: &Self::Path) -> io::Result<Self::Reader>;
    fn metadata(path: &Self::Path) -> io::Result<Metadata>;
    fn data_home() -> Option<Self::PathBuf>;
    fn lease(root: &Self::Path, path: &Self::Path) -> Result<Self::Lease>;
    fn files(root: &Self::Path) -> Result<Vec<Self::PathBuf>>;
    fn remove(root: &Self::Path, path: &Self::Path, hooks: &impl Hooks) -> Result<()>;
    fn validate_destination(root: &Self::Path, path: &Self::Path) -> Result<()>;
    fn read(path: &Self::Path, limit: u64) -> Result<Option<Vec<u8>>>;
    fn replace<E>(
        root: &Self::Path,
        path: &Self::Path,
        temporary_prefix: &str,
        bytes: &[u8],
        revalidate: impl FnOnce() -> std::result::Result<(), E>,
        hooks: &impl Hooks,
    ) -> std::result::Result<(), ReplaceFailure<E>>;
}
