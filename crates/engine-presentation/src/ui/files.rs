//! Cold image-read capability. Admission, integrity and decode remain with UI resources.
use std::{
    io,
    path::{Path, PathBuf},
};
pub trait ImageFiles {
    type Reader: ai_game_resources::source::ReadStream;
    fn canonicalize(path: &Path) -> io::Result<PathBuf>;
    fn open_read(path: &Path) -> io::Result<Self::Reader>;
}
