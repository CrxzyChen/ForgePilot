//! Consumer diagnostics are captured only when a new CPU job is admitted.
pub trait ReadTiming: Send + 'static {
    fn start(&mut self);
    fn finish(&mut self, failed: bool);
    fn consume(self);
}
pub trait JobContext: Send + 'static {
    type Scope;
    type Timing: ReadTiming;
    fn capture(key: &str) -> (Self, Option<Self::Timing>)
    where
        Self: Sized;
    fn enter(&self) -> Self::Scope;
    fn dependency_wait(key: &str, busy: &str);
}
#[derive(Debug)]
pub struct NoContext;
impl ReadTiming for () {
    fn start(&mut self) {}
    fn finish(&mut self, _: bool) {}
    fn consume(self) {}
}
impl JobContext for NoContext {
    type Scope = ();
    type Timing = ();
    fn capture(_: &str) -> (Self, Option<()>) {
        (Self, None)
    }
    fn enter(&self) {}
    fn dependency_wait(_: &str, _: &str) {}
}
