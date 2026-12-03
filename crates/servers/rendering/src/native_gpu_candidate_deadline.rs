//! Monotonic delivery age, independent of Tick count and window visibility.
use std::time::{Duration, Instant};
pub const MAX_AGE: Duration = Duration::from_secs(5);
pub fn expired(deadline: Option<Instant>, now: Instant) -> bool {
    deadline.is_some_and(|deadline| now >= deadline)
}
