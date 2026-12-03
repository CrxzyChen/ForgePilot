//! Read-only capability projection. It never falls through to a write backend.
use crate::files::*;
use std::{io, marker::PhantomData};
#[derive(Debug)]
pub struct ReadOnly<F>(PhantomData<F>);
fn denied() -> Error {
    Error::new(ErrorKind::Permission, "Provider is read-only")
}
impl<F: Files> Files for ReadOnly<F> {
    type Path = F::Path;
    type PathBuf = F::PathBuf;
    type Reader = F::Reader;
    type Lease = F::Lease;
    fn capabilities(root: &Self::Path) -> Capabilities {
        let mut result = F::capabilities(root);
        result.writable = false;
        result.atomic_replace = false;
        result.file_sync = false;
        result.directory_sync = false;
        result
    }
    fn canonicalize(path: &Self::Path) -> io::Result<Self::PathBuf> {
        F::canonicalize(path)
    }
    fn open_read(path: &Self::Path) -> io::Result<Self::Reader> {
        F::open_read(path)
    }
    fn metadata(path: &Self::Path) -> io::Result<Metadata> {
        F::metadata(path)
    }
    fn data_home() -> Option<Self::PathBuf> {
        None
    }
    fn lease(_: &Self::Path, _: &Self::Path) -> Result<Self::Lease> {
        Err(denied())
    }
    fn files(root: &Self::Path) -> Result<Vec<Self::PathBuf>> {
        F::files(root)
    }
    fn validate_destination(_: &Self::Path, _: &Self::Path) -> Result<()> {
        Err(denied())
    }
    fn remove(_: &Self::Path, _: &Self::Path, _: &impl Hooks) -> Result<()> {
        Err(denied())
    }
    fn read(path: &Self::Path, limit: u64) -> Result<Option<Vec<u8>>> {
        F::read(path, limit)
    }
    fn replace<E>(
        _: &Self::Path,
        _: &Self::Path,
        _: &str,
        _: &[u8],
        _: impl FnOnce() -> std::result::Result<(), E>,
        _: &impl Hooks,
    ) -> std::result::Result<(), ReplaceFailure<E>> {
        Err(denied().into())
    }
}
