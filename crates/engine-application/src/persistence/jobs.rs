//! Owned Host jobs composed on the Storage Server ordered owner; no live World.
use super::capture::CapturedSave;
use serde_json::{Value, json};
use std::path::PathBuf;

#[derive(Default, Clone)]
pub struct Options {
    #[cfg(any(test, feature = "inspection"))]
    pub hook: Option<std::sync::Arc<dyn Fn(&Origin, Point) + Send + Sync>>,
    #[cfg(any(test, feature = "inspection"))]
    pub faults: Vec<&'static str>,
}
#[cfg(any(test, feature = "inspection"))]
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Point {
    BeforeAdmission,
    BeforeWrite,
    AfterWrite,
    BeforeRead,
    AfterRead,
}
impl Options {
    pub fn before_admission(&self, _origin: &Origin) {
        #[cfg(any(test, feature = "inspection"))]
        if let Some(hook) = &self.hook {
            hook(_origin, Point::BeforeAdmission);
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Origin {
    pub session: String,
    pub revision: String,
    pub id: String,
    pub slot: String,
    pub tick: u64,
    pub sdk: bool,
}
impl Origin {
    pub fn result(&self, result: Result<Value, String>) -> Value {
        let mut receipt = result.unwrap_or_else(|message| {
            let parsed: Value =
                serde_json::from_str(&message).unwrap_or_else(|_| json!({"code":message}));
            json!({"requestId":self.id,"slot":self.slot,"status":"failed",
                "code":parsed["code"].as_str().unwrap_or("NATIVE_SAVE_FAILED"),"message":message})
        });
        receipt["tick"] = json!(self.tick);
        if self.sdk {
            receipt["originSession"] = json!(self.session);
        }
        receipt
    }
}
pub struct Job<R = PathBuf> {
    pub origin: Origin,
    pub saved: CapturedSave,
    pub root: R,
    pub game: String,
}
pub struct Completion {
    pub origin: Origin,
    pub receipt: Value,
}
pub enum Work<R = PathBuf> {
    Save(Job<R>),
    Replacement(crate::persistence::candidate::Job<R>),
}
pub enum Output {
    Save(Completion),
    Replacement(crate::persistence::candidate::Completion),
}
impl<R> Work<R> {
    pub fn origin(&self) -> &Origin {
        match self {
            Self::Save(job) => &job.origin,
            Self::Replacement(job) => &job.origin,
        }
    }
    pub fn replacing(&self) -> bool {
        matches!(self, Self::Replacement(_))
    }
    pub fn failed(&self, error: String) -> Output {
        match self {
            Self::Save(job) => Output::Save(Completion {
                origin: job.origin.clone(),
                receipt: job.origin.result(Err(error)),
            }),
            Self::Replacement(job) => Output::Replacement(job.failed(error)),
        }
    }
    fn run<C: ai_game_storage::Context<OwnedRoot = R>>(self, options: &Options) -> Output {
        match self {
            Self::Save(job) => Output::Save(job.run::<C>(options)),
            Self::Replacement(job) => Output::Replacement(job.run::<C>(options)),
        }
    }
}
impl Output {
    pub fn measurements(&self) -> Option<Value> {
        match self {
            Self::Save(_) => None,
            Self::Replacement(c) => Some(c.measurements()),
        }
    }
    pub fn origin(&self) -> &Origin {
        match self {
            Self::Save(c) => &c.origin,
            Self::Replacement(c) => &c.origin,
        }
    }
    pub fn outcome(&self) -> Value {
        match self {
            Self::Save(c) => c.receipt.clone(),
            Self::Replacement(c) => c.outcome(),
        }
    }
    pub fn fail(&mut self, error: String) {
        match self {
            Self::Save(c) => c.receipt = c.origin.result(Err(error)),
            Self::Replacement(c) => c.fail(error),
        }
    }
}
impl<R> Job<R> {
    fn run<C: ai_game_storage::Context<OwnedRoot = R>>(self, _options: &Options) -> Completion {
        #[cfg(any(test, feature = "inspection"))]
        if let Some(hook) = &_options.hook {
            hook(&self.origin, Point::BeforeWrite);
        }
        #[cfg(any(test, feature = "inspection"))]
        let _faults = ai_game_storage::inspection::Injection::start(&_options.faults);
        let mut profile =
            crate::observation::save::Scope::start_role(&self.origin.id, self.origin.tick, "io");
        let receipt = self.origin.result(self.saved.write::<C>(
            ai_game_storage::as_root::<C>(&self.root),
            &self.game,
            &self.origin.slot,
            &self.origin.id,
        ));
        profile.complete(receipt["status"] == "saved");
        #[cfg(any(test, feature = "inspection"))]
        if let Some(hook) = &_options.hook {
            hook(&self.origin, Point::AfterWrite);
        }
        Completion {
            origin: self.origin,
            receipt,
        }
    }
}

/// Statically bind the detached operation to the Host-selected Storage capability.
/// No capability lookup, virtual dispatch or allocation is added to execution ticks.
pub struct BoundWork<C: ai_game_storage::Context>(
    Work<C::OwnedRoot>,
    std::marker::PhantomData<fn() -> C>,
);
impl<R> Work<R> {
    pub fn bind<C: ai_game_storage::Context<OwnedRoot = R>>(self) -> BoundWork<C> {
        BoundWork(self, std::marker::PhantomData)
    }
}
impl<C: ai_game_storage::Context + 'static> ai_game_storage::StorageJob for BoundWork<C> {
    type Context = Options;
    type Completion = Output;
    fn execute(self, options: &Options) -> Output {
        self.0.run::<C>(options)
    }
}
pub type SaveService<C> = ai_game_storage::StorageServer<BoundWork<C>>;
