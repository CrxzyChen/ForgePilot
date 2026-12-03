//! Owned, bounded byte-stream namespace. No OS handles or global mount registry.
//! This is a restricted provider, not a browser/mobile persistence implementation.
use ai_game_platform_api::files::*;
use std::{
    borrow::Borrow,
    collections::{BTreeMap, BTreeSet},
    io::{self, Read, Seek, SeekFrom},
    ops::Deref,
    path::{Component, Path, PathBuf},
    sync::{
        Arc, Mutex,
        atomic::{AtomicUsize, Ordering},
    },
};

#[derive(Clone, Copy, Debug)]
pub struct Limits {
    pub bytes: usize,
    pub files: usize,
    pub chunk: usize,
    pub readable: bool,
    pub writable: bool,
    pub atomic_replace: bool,
    pub case_sensitive: bool,
}
#[derive(Debug)]
struct Account {
    used: AtomicUsize,
    readers: AtomicUsize,
    limit: usize,
}
#[derive(Debug)]
struct Blob {
    bytes: Vec<u8>,
    account: Arc<Account>,
}
impl Blob {
    fn new(bytes: &[u8], account: &Arc<Account>) -> Result<Arc<Self>> {
        account
            .used
            .fetch_update(Ordering::AcqRel, Ordering::Acquire, |n| {
                n.checked_add(bytes.len()).filter(|n| *n <= account.limit)
            })
            .map_err(|_| Error::new(ErrorKind::Quota, "Provider live byte budget"))?;
        Ok(Arc::new(Self {
            bytes: bytes.to_vec(),
            account: account.clone(),
        }))
    }
}
impl Drop for Blob {
    fn drop(&mut self) {
        self.account
            .used
            .fetch_sub(self.bytes.len(), Ordering::AcqRel);
    }
}
#[derive(Debug)]
struct State {
    limits: Limits,
    account: Arc<Account>,
    files: Mutex<BTreeMap<String, Arc<Blob>>>,
    leases: Mutex<BTreeSet<String>>,
}
#[derive(Debug)]
pub struct StreamAddress {
    state: Arc<State>,
    key: PathBuf,
}
#[derive(Debug)]
pub struct StreamPath(StreamAddress);
impl Clone for StreamPath {
    fn clone(&self) -> Self {
        self.0.to_owned()
    }
}
impl ToOwned for StreamAddress {
    type Owned = StreamPath;
    fn to_owned(&self) -> StreamPath {
        StreamPath(Self {
            state: self.state.clone(),
            key: self.key.clone(),
        })
    }
}
impl Deref for StreamPath {
    type Target = StreamAddress;
    fn deref(&self) -> &StreamAddress {
        &self.0
    }
}
impl Borrow<StreamAddress> for StreamPath {
    fn borrow(&self) -> &StreamAddress {
        &self.0
    }
}
impl Address for StreamAddress {
    fn join(&self, name: impl AsRef<Path>) -> StreamPath {
        StreamPath(Self {
            state: self.state.clone(),
            key: self.key.join(name),
        })
    }
    fn file_name(&self) -> Option<&std::ffi::OsStr> {
        self.key.file_name()
    }
}
#[derive(Debug, PartialEq, Eq)]
pub struct Usage {
    pub live_bytes: usize,
    pub files: usize,
    pub readers: usize,
    pub leases: usize,
}
impl StreamPath {
    pub fn new(limits: Limits, entries: Vec<(String, Vec<u8>)>) -> Result<Self> {
        if limits.bytes == 0
            || limits.bytes > 256 * 1024 * 1024
            || limits.files == 0
            || limits.files > 4096
            || limits.chunk == 0
            || limits.chunk > 65536
            || entries.len() > limits.files
        {
            return Err(Error::new(ErrorKind::Limit, "Invalid provider limits"));
        }
        let state = Arc::new(State {
            limits,
            account: Arc::new(Account {
                used: AtomicUsize::new(0),
                readers: AtomicUsize::new(0),
                limit: limits.bytes,
            }),
            files: Mutex::new(BTreeMap::new()),
            leases: Mutex::new(BTreeSet::new()),
        });
        let root = Self(StreamAddress {
            state,
            key: PathBuf::new(),
        });
        for (name, bytes) in entries {
            let path = root.join(name);
            let key = key(&path)?;
            if key.is_empty() {
                return Err(Error::new(ErrorKind::InvalidFile, "Empty provider key"));
            }
            let blob = Blob::new(&bytes, &root.state.account)?;
            if root.state.files.lock().unwrap().insert(key, blob).is_some() {
                return Err(Error::new(ErrorKind::InvalidFile, "Duplicate provider key"));
            }
        }
        Ok(root)
    }
    pub fn usage(&self) -> Usage {
        Usage {
            live_bytes: self.state.account.used.load(Ordering::Acquire),
            files: self.state.files.lock().unwrap().len(),
            readers: self.state.account.readers.load(Ordering::Acquire),
            leases: self.state.leases.lock().unwrap().len(),
        }
    }
}
fn key(path: &StreamAddress) -> Result<String> {
    let name = path
        .key
        .to_str()
        .ok_or_else(|| Error::new(ErrorKind::InvalidFile, "Provider keys must be Unicode"))?;
    if (!name.is_empty()
        && name
            .split(['/', '\\'])
            .any(|s| s.is_empty() || s == "." || s == ".." || s.contains(':')))
        || name.len() > 1024
        || name.chars().any(char::is_control)
        || path
            .key
            .components()
            .any(|p| !matches!(p, Component::Normal(_)))
    {
        return Err(Error::new(ErrorKind::InvalidFile, "Invalid provider key"));
    }
    let key = name.replace('\\', "/");
    Ok(if path.state.limits.case_sensitive {
        key
    } else {
        key.to_lowercase()
    })
}
fn io_error(error: Error) -> io::Error {
    io::Error::new(
        match error.kind {
            ErrorKind::Permission => io::ErrorKind::PermissionDenied,
            ErrorKind::Limit | ErrorKind::Quota => io::ErrorKind::OutOfMemory,
            _ => io::ErrorKind::InvalidInput,
        },
        error.message,
    )
}
fn metadata(bytes: usize) -> Metadata {
    Metadata {
        bytes: bytes as u64,
        file: true,
        symlink: false,
        reparse: false,
    }
}
#[derive(Debug)]
pub struct StreamRead {
    blob: Arc<Blob>,
    position: u64,
    chunk: usize,
}
impl Drop for StreamRead {
    fn drop(&mut self) {
        self.blob.account.readers.fetch_sub(1, Ordering::AcqRel);
    }
}
impl Read for StreamRead {
    fn read(&mut self, output: &mut [u8]) -> io::Result<usize> {
        let offset = self.position.min(self.blob.bytes.len() as u64) as usize;
        let n = output
            .len()
            .min(self.chunk)
            .min(self.blob.bytes.len() - offset);
        output[..n].copy_from_slice(&self.blob.bytes[offset..offset + n]);
        self.position += n as u64;
        Ok(n)
    }
}
impl Seek for StreamRead {
    fn seek(&mut self, offset: SeekFrom) -> io::Result<u64> {
        let next = match offset {
            SeekFrom::Start(n) => n as i128,
            SeekFrom::End(n) => self.blob.bytes.len() as i128 + n as i128,
            SeekFrom::Current(n) => self.position as i128 + n as i128,
        };
        if next < 0 || next > u64::MAX as i128 {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "Invalid stream position",
            ));
        }
        self.position = next as u64;
        Ok(self.position)
    }
}
impl ReadStream for StreamRead {
    fn metadata(&self) -> io::Result<Metadata> {
        Ok(metadata(self.blob.bytes.len()))
    }
}
#[derive(Debug)]
pub struct StreamLease {
    state: Arc<State>,
    key: String,
}
impl Drop for StreamLease {
    fn drop(&mut self) {
        self.state.leases.lock().unwrap().remove(&self.key);
    }
}
#[derive(Debug)]
pub struct StreamFiles;
impl Files for StreamFiles {
    type Path = StreamAddress;
    type PathBuf = StreamPath;
    type Reader = StreamRead;
    type Lease = StreamLease;
    fn capabilities(root: &StreamAddress) -> Capabilities {
        let l = root.state.limits;
        Capabilities {
            readable: l.readable,
            writable: l.writable,
            atomic_replace: l.atomic_replace,
            file_sync: false,
            directory_sync: false,
            case_sensitive: Some(l.case_sensitive),
        }
    }
    fn canonicalize(path: &StreamAddress) -> io::Result<StreamPath> {
        key(path).map_err(io_error)?;
        Ok(path.to_owned())
    }
    fn open_read(path: &StreamAddress) -> io::Result<StreamRead> {
        if !path.state.limits.readable {
            return Err(io::Error::new(
                io::ErrorKind::PermissionDenied,
                "Provider read denied",
            ));
        }
        let name = key(path).map_err(io_error)?;
        let blob = path
            .state
            .files
            .lock()
            .unwrap()
            .get(&name)
            .cloned()
            .ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, "Provider key missing"))?;
        blob.account
            .readers
            .fetch_update(Ordering::AcqRel, Ordering::Acquire, |n| {
                (n < 64).then_some(n + 1)
            })
            .map_err(|_| io::Error::other("Provider reader limit"))?;
        Ok(StreamRead {
            blob,
            position: 0,
            chunk: path.state.limits.chunk,
        })
    }
    fn metadata(path: &StreamAddress) -> io::Result<Metadata> {
        if !path.state.limits.readable {
            return Err(io::Error::new(
                io::ErrorKind::PermissionDenied,
                "Provider read denied",
            ));
        }
        path.state
            .files
            .lock()
            .unwrap()
            .get(&key(path).map_err(io_error)?)
            .map(|b| metadata(b.bytes.len()))
            .ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, "Provider key missing"))
    }
    fn data_home() -> Option<StreamPath> {
        None
    }
    fn validate_destination(root: &StreamAddress, path: &StreamAddress) -> Result<()> {
        let parent = key(root)?;
        let name = key(path)?;
        if !Arc::ptr_eq(&root.state, &path.state)
            || name.is_empty()
            || (!parent.is_empty() && !name.starts_with(&(parent + "/")))
        {
            return Err(Error::new(
                ErrorKind::InvalidFile,
                "Address outside provider namespace",
            ));
        }
        Ok(())
    }
    fn lease(root: &StreamAddress, path: &StreamAddress) -> Result<StreamLease> {
        Self::validate_destination(root, path)?;
        let name = key(path)?;
        let mut leases = root.state.leases.lock().unwrap();
        if leases.len() >= 64 || !leases.insert(name.clone()) {
            return Err(Error::new(ErrorKind::Busy, "Provider lease busy"));
        }
        Ok(StreamLease {
            state: root.state.clone(),
            key: name,
        })
    }
    fn files(root: &StreamAddress) -> Result<Vec<StreamPath>> {
        if !root.state.limits.readable {
            return Err(Error::new(ErrorKind::Permission, "Provider read denied"));
        }
        let name = key(root)?;
        Ok(root
            .state
            .files
            .lock()
            .unwrap()
            .keys()
            .filter(|k| Path::new(k).parent().and_then(Path::to_str) == Some(name.as_str()))
            .map(|k| {
                StreamPath(StreamAddress {
                    state: root.state.clone(),
                    key: PathBuf::from(k),
                })
            })
            .collect())
    }
    fn remove(root: &StreamAddress, path: &StreamAddress, hooks: &impl Hooks) -> Result<()> {
        Self::validate_destination(root, path)?;
        if !root.state.limits.writable {
            return Err(Error::new(ErrorKind::Permission, "Provider is read-only"));
        }
        hooks
            .check(Stage::Reclaim)
            .map_err(|e| Error::new(ErrorKind::Io, e))?;
        root.state
            .files
            .lock()
            .unwrap()
            .remove(&key(path)?)
            .ok_or_else(|| Error::new(ErrorKind::Io, "Provider key missing"))?;
        Ok(())
    }
    fn read(path: &StreamAddress, limit: u64) -> Result<Option<Vec<u8>>> {
        let reader = match Self::open_read(path) {
            Ok(r) => r,
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
            Err(e) => {
                return Err(Error::new(
                    if e.kind() == io::ErrorKind::PermissionDenied {
                        ErrorKind::Permission
                    } else {
                        ErrorKind::Io
                    },
                    e,
                ));
            }
        };
        if reader.blob.bytes.len() as u64 > limit {
            return Err(Error::new(ErrorKind::Limit, "Provider read limit"));
        }
        let mut bytes = Vec::with_capacity(reader.blob.bytes.len());
        reader
            .take(limit.saturating_add(1))
            .read_to_end(&mut bytes)
            .map_err(|e| Error::new(ErrorKind::Io, e))?;
        Ok(Some(bytes))
    }
    fn replace<E>(
        root: &StreamAddress,
        path: &StreamAddress,
        _prefix: &str,
        bytes: &[u8],
        revalidate: impl FnOnce() -> std::result::Result<(), E>,
        hooks: &impl Hooks,
    ) -> std::result::Result<(), ReplaceFailure<E>> {
        Self::validate_destination(root, path)?;
        if !root.state.limits.writable {
            return Err(Error::new(ErrorKind::Permission, "Provider is read-only").into());
        }
        if !root.state.limits.atomic_replace {
            return Err(Error::new(
                ErrorKind::AtomicUnavailable,
                "Provider has no atomic replacement",
            )
            .into());
        }
        hooks.observe(Stage::Open);
        hooks.observe(Stage::Write);
        let result = (|| {
            if hooks.partial_write_fault() {
                return Err(ReplaceCause::Io(Error::new(
                    ErrorKind::Write,
                    "injected partial write",
                )));
            }
            let candidate = Blob::new(bytes, &root.state.account).map_err(ReplaceCause::Io)?;
            hooks.observe(Stage::Sync);
            hooks
                .check(Stage::Sync)
                .map_err(|e| ReplaceCause::Io(Error::new(ErrorKind::Write, e)))?;
            hooks.observe(Stage::Rename);
            revalidate().map_err(ReplaceCause::Revalidation)?;
            hooks
                .check(Stage::Rename)
                .map_err(|e| ReplaceCause::Io(Error::new(ErrorKind::Write, e)))?;
            let name = key(path).map_err(ReplaceCause::Io)?;
            let mut files = root.state.files.lock().unwrap();
            if !files.contains_key(&name) && files.len() >= root.state.limits.files {
                return Err(ReplaceCause::Io(Error::new(
                    ErrorKind::Quota,
                    "Provider file limit",
                )));
            }
            files.insert(name, candidate);
            Ok(())
        })();
        result.map_err(|cause| ReplaceFailure {
            cause,
            cleanup: hooks.check(Stage::Cleanup).err(),
        })
    }
}
