//! Explicit process-lifetime observation. No implicit arbitrary-thread inheritance.
use crate::resource_decode_cost::{Observer, Resource};
use serde_json::{Value, json};
use std::{cell::RefCell, ffi::OsString, sync::Arc};

pub struct Owner {
    id: String,
    observer: Observer,
}
pub type Context = Option<Arc<Owner>>;
thread_local! { static CURRENT: RefCell<Context> = const { RefCell::new(None) }; }
pub struct Guard(Context, std::marker::PhantomData<std::rc::Rc<()>>);
impl Drop for Guard {
    fn drop(&mut self) {
        CURRENT.with(|current| *current.borrow_mut() = self.0.take());
    }
}
pub fn enter(context: Context) -> Guard {
    Guard(
        CURRENT.with(|current| std::mem::replace(&mut *current.borrow_mut(), context)),
        std::marker::PhantomData,
    )
}
pub fn capture() -> Context {
    CURRENT.with(|current| current.borrow().clone())
}
impl Owner {
    pub fn identity(&self) -> &str {
        &self.id
    }
    pub fn read_source(&self) -> (String, Observer) {
        (self.id.clone(), self.observer.clone())
    }
    pub fn new(id: impl FnOnce() -> Result<String, String>) -> Result<Arc<Self>, String> {
        Ok(Arc::new(Self {
            id: id().map_err(|_| "PLAYER_DECODE_OWNER_ID")?,
            observer: Observer::default(),
        }))
    }
    pub fn report(owner: &Arc<Self>, result: &Result<(), String>) -> Value {
        // At the report boundary the main thread guard is already released.
        // Remaining transferred owners may be queued, running, or retiring.
        let outstanding = Arc::strong_count(owner) - 1;
        let data =
            serde_json::to_value(owner.observer.snapshot()).expect("finite bounded decoder data");
        let error_code = result
            .as_ref()
            .err()
            .and_then(|error| error.split(':').next())
            .filter(|code| {
                !code.is_empty()
                    && code.len() <= 128
                    && code
                        .bytes()
                        .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit() || b == b'_')
            });
        json!({"version":"native-player-live-decode/1", "owner":owner.id,
            "scope":"player-lifetime-decoder-invocations", "addressMode":"content-sha256-and-project-path",
            "qualification":"NOT_EVALUATED", "succeeded":result.is_ok(), "errorCode":error_code,
            "outstandingContexts":outstanding, "complete":outstanding == 0 && data["complete"] == true,
            "data":data})
    }
}
pub fn selected(arguments: &[OsString]) -> Result<bool, String> {
    let positions: Vec<_> = arguments
        .iter()
        .enumerate()
        .filter(|(_, a)| *a == "--observe-player-resource-decode")
        .map(|(i, _)| i)
        .collect();
    if positions.is_empty() {
        return Ok(false);
    }
    if positions.len() != 1
        || arguments.get(positions[0] + 1).and_then(|s| s.to_str())
            != Some("native-player-live-decode/1")
        || arguments.iter().filter_map(|s| s.to_str()).any(|s| {
            s.starts_with("--inspect-")
                || s.starts_with("--observe-") && s != "--observe-player-resource-decode"
                || matches!(
                    s,
                    "--verify"
                        | "--render-snapshot"
                        | "--scene-preview-stdio"
                        | "--scene-source-preview-stdio"
                        | "--master-audio-stdin"
                )
        })
    {
        return Err("PLAYER_DECODE_OBSERVATION_SELECTION".into());
    }
    Ok(true)
}
pub fn with_verified<T>(path: &str, hash: &str, action: impl FnOnce() -> T) -> T {
    let Some(owner) = capture() else {
        return action();
    };
    if !owner
        .observer
        .accepts_address("content:sha256/".len() + hash.len(), path.len(), hash.len())
    {
        return owner.observer.with_unaddressed(action);
    }
    if path.is_empty()
        || path.len() > 1024
        || path.contains(['\\', ':'])
        || path.chars().any(char::is_control)
        || path
            .split('/')
            .any(|p| p.is_empty() || p == "." || p == "..")
        || hash.len() != 64
        || !hash
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
    {
        return owner.observer.with_unaddressed(action);
    }
    owner.observer.with_resource(
        &Resource {
            id: format!("content:sha256/{hash}"),
            path: path.to_owned(),
            sha256: hash.to_owned(),
        },
        action,
    )
}
pub fn with_bytes<T>(
    path: &str,
    bytes: &[u8],
    verified: Option<&str>,
    action: impl FnOnce() -> T,
) -> T {
    let Some(owner) = capture() else {
        return action();
    };
    if !owner
        .observer
        .accepts_address("content:sha256/".len() + 64, path.len(), 64)
    {
        return owner.observer.with_unaddressed(action);
    }
    if let Some(hash) = verified {
        return with_verified(path, hash, action);
    }
    use sha2::{Digest, Sha256};
    with_verified(path, &format!("{:x}", Sha256::digest(bytes)), action)
}
