//! Process/system location facts; callers choose their product layout.
use std::{io, path::PathBuf};
pub trait System {
    fn executable() -> io::Result<PathBuf>;
    fn data_home() -> Option<PathBuf>;
}
