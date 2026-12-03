//! Storage error/observation policy over the selected byte provider.
use crate::{Context, context::Stage as SaveStage};
use crate::{OwnedRoot, Root};
use ai_game_platform_api::files::{Error, ErrorKind, Files, Hooks, ReplaceCause, Stage};

pub(super) type SaveResult<T> = Result<T, (&'static str, String)>;
pub(super) fn error(code: &'static str, message: impl ToString) -> (&'static str, String) {
    (code, message.to_string())
}
fn storage_error(error: Error) -> (&'static str, String) {
    let code = match error.kind {
        ErrorKind::InvalidDirectory => "SAVE_DIRECTORY_INVALID",
        ErrorKind::InvalidFile => "SAVE_FILE_INVALID",
        ErrorKind::Io => "SAVE_IO_FAILED",
        ErrorKind::Write => "SAVE_WRITE_FAILED",
        ErrorKind::Busy => "SAVE_BUSY",
        ErrorKind::Limit => "SAVE_SIZE_LIMIT",
        ErrorKind::Permission => "SAVE_PERMISSION_DENIED",
        ErrorKind::AtomicUnavailable => "SAVE_ATOMIC_UNAVAILABLE",
        ErrorKind::Quota => "SAVE_PROVIDER_LIMIT",
    };
    let message = match error.kind {
        ErrorKind::InvalidDirectory => "Invalid save directory".to_owned(),
        ErrorKind::InvalidFile if error.message == "Invalid file" => "Invalid save file".to_owned(),
        ErrorKind::Limit => "Save exceeds 4 MiB".to_owned(),
        _ => error.message,
    };
    (code, message)
}
struct SaveHooks<C>(std::marker::PhantomData<C>);
impl<C: Context> Hooks for SaveHooks<C> {
    fn observe(&self, stage: Stage) {
        let stage = match stage {
            Stage::Open => SaveStage::Open,
            Stage::Write => SaveStage::Write,
            Stage::Sync => SaveStage::Sync,
            Stage::Rename => SaveStage::Rename,
            Stage::Cleanup | Stage::Reclaim => return,
        };
        C::save_mark(stage);
    }
    #[cfg(any(test, feature = "inspection"))]
    fn check(&self, stage: Stage) -> std::io::Result<()> {
        crate::inspection::check(match stage {
            Stage::Sync => "sync",
            Stage::Rename => "rename",
            Stage::Cleanup => "cleanup",
            Stage::Reclaim => "reclaim",
            Stage::Open | Stage::Write => return Ok(()),
        })
    }
    #[cfg(any(test, feature = "inspection"))]
    fn partial_write_fault(&self) -> bool {
        crate::inspection::fault("partial-write")
    }
}
pub(super) fn data_home<C: Context>() -> Option<OwnedRoot<C>> {
    C::Files::data_home()
}
pub(super) fn lease<C: Context>(
    root: &Root<C>,
    path: &Root<C>,
) -> SaveResult<<C::Files as Files>::Lease> {
    C::Files::lease(root, path).map_err(storage_error)
}
pub(super) fn files<C: Context>(root: &Root<C>) -> SaveResult<Vec<OwnedRoot<C>>> {
    C::Files::files(root).map_err(storage_error)
}
pub(super) fn remove<C: Context>(root: &Root<C>, path: &Root<C>) -> SaveResult<()> {
    C::Files::remove(root, path, &SaveHooks::<C>(std::marker::PhantomData)).map_err(storage_error)
}
pub(super) fn validate_destination<C: Context>(root: &Root<C>, path: &Root<C>) -> SaveResult<()> {
    C::Files::validate_destination(root, path).map_err(storage_error)
}
pub(super) fn read<C: Context>(path: &Root<C>, limit: u64) -> SaveResult<Option<Vec<u8>>> {
    C::Files::read(path, limit).map_err(storage_error)
}
pub(super) fn replace<C: Context>(
    root: &Root<C>,
    path: &Root<C>,
    prefix: &str,
    bytes: &[u8],
    revalidate: impl FnOnce() -> SaveResult<()>,
) -> SaveResult<()> {
    C::Files::replace(
        root,
        path,
        prefix,
        bytes,
        revalidate,
        &SaveHooks::<C>(std::marker::PhantomData),
    )
    .map_err(|failure| {
        let (code, message) = match failure.cause {
            ReplaceCause::Io(error) => storage_error(error),
            ReplaceCause::Revalidation(error) => error,
        };
        match failure.cleanup {
            Some(error) => (
                code,
                format!("{message}; temporary save cleanup failed: {error}"),
            ),
            None => (code, message),
        }
    })
}

pub(super) fn admit_write<C: Context>(root: &Root<C>) -> SaveResult<()> {
    let capabilities = C::Files::capabilities(root);
    if !capabilities.writable {
        return Err(storage_error(Error::new(
            ErrorKind::Permission,
            "Provider is read-only",
        )));
    }
    if !capabilities.atomic_replace {
        return Err(storage_error(Error::new(
            ErrorKind::AtomicUnavailable,
            "Provider has no atomic replacement",
        )));
    }
    Ok(())
}
