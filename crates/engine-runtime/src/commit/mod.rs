//! Semantic commit identity shared by runtime hosts and detached consumers.
//! This DTO contains no world, VM, renderer, device or wall-clock ownership.
use serde::{Deserialize, Serialize};

pub const VERSION: &str = "engine-commit-identity/1";

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CommitIdentity {
    pub version: String,
    pub session: String,
    pub execution_revision: String,
    pub generation: u64,
    pub sequence: u64,
    pub tick: u64,
}

#[derive(Clone, Copy)]
pub enum CommitKind {
    Tick,
    Control,
    Replacement,
}

impl CommitIdentity {
    pub fn initial(session: &str, revision: &str, tick: u64) -> Self {
        Self {
            version: VERSION.into(),
            session: session.into(),
            execution_revision: revision.into(),
            generation: 1,
            sequence: 0,
            tick,
        }
    }
    pub fn validate(&self) -> Result<(), &'static str> {
        // Safe integer range keeps this identity lossless on the Studio transport.
        const MAX: u64 = (1 << 53) - 1;
        if self.version != VERSION
            || !self.session.starts_with("session:")
            || self.session.len() <= 8
            || self.execution_revision.is_empty()
            || self.generation == 0
            || self.generation > MAX
            || self.sequence > MAX
            || self.tick > MAX
        {
            return Err("COMMIT_IDENTITY_INVALID");
        }
        Ok(())
    }
    /// The reliable commit stream is contiguous. Presentation coalescing must
    /// explicitly establish a different cursor instead of relaxing this check.
    pub fn validate_after(&self, previous: &Self, kind: CommitKind) -> Result<(), &'static str> {
        self.validate()?;
        previous.validate()?;
        if self.sequence != previous.sequence + 1 {
            return Err("COMMIT_SEQUENCE_ORDER");
        }
        match kind {
            CommitKind::Replacement => {
                if self.generation != previous.generation + 1 || self.session == previous.session {
                    return Err("COMMIT_REPLACEMENT_IDENTITY");
                }
            }
            CommitKind::Tick | CommitKind::Control => {
                if self.generation != previous.generation
                    || self.session != previous.session
                    || self.execution_revision != previous.execution_revision
                {
                    return Err("COMMIT_WORLD_IDENTITY");
                }
                let expected = previous.tick + u64::from(matches!(kind, CommitKind::Tick));
                if self.tick != expected {
                    return Err("COMMIT_TICK_ORDER");
                }
            }
        }
        Ok(())
    }
    pub fn next(
        &self,
        session: &str,
        revision: &str,
        tick: u64,
        kind: CommitKind,
    ) -> Result<Self, &'static str> {
        self.validate()?;
        let next = Self {
            version: VERSION.into(),
            session: session.into(),
            execution_revision: revision.into(),
            generation: self.generation + u64::from(matches!(kind, CommitKind::Replacement)),
            sequence: self.sequence + 1,
            tick,
        };
        next.validate_after(self, kind)?;
        Ok(next)
    }
}
