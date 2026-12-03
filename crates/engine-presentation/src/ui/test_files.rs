//! Filesystem-backed fixture capability; never linked into an ordinary Presentation build.
pub(super) struct TestFiles;
impl super::files::ImageFiles for TestFiles {
    type Reader = TestRead;
    fn canonicalize(path: &std::path::Path) -> std::io::Result<std::path::PathBuf> {
        path.canonicalize()
    }
    fn open_read(path: &std::path::Path) -> std::io::Result<TestRead> {
        std::fs::File::open(path).map(TestRead)
    }
}

pub(super) struct TestRead(std::fs::File);
impl std::io::Read for TestRead {
    fn read(&mut self, bytes: &mut [u8]) -> std::io::Result<usize> {
        std::io::Read::read(&mut self.0, bytes)
    }
}
impl std::io::Seek for TestRead {
    fn seek(&mut self, position: std::io::SeekFrom) -> std::io::Result<u64> {
        std::io::Seek::seek(&mut self.0, position)
    }
}
impl ai_game_resources::source::ReadStream for TestRead {
    fn metadata(&self) -> std::io::Result<ai_game_resources::source::Metadata> {
        self.0
            .metadata()
            .map(|m| ai_game_resources::source::Metadata {
                bytes: m.len(),
                file: m.is_file(),
                symlink: m.file_type().is_symlink(),
                reparse: false,
            })
    }
}
