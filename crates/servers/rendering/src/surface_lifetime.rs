//! Surface identity is independent of the GPU and committed scene generations.
#[derive(Default)]
pub(crate) struct Lifetime { generation: u64, suspended: bool }
impl Lifetime {
    pub(crate) fn suspend(&mut self) -> Result<u64, String> {
        if !self.suspended {
            self.generation=self.generation.checked_add(1).ok_or("RENDER_SURFACE_GENERATION_EXHAUSTED")?;
            self.suspended=true;
        }
        Ok(self.generation)
    }
    pub(crate) fn suspended(&self) -> bool { self.suspended }
    pub(crate) fn admit(&self, generation:u64) -> Result<(), String> {
        if !self.suspended || self.generation!=generation {return Err("RENDER_SURFACE_GENERATION_STALE".into());}
        Ok(())
    }
    pub(crate) fn resume(&mut self, generation:u64) -> Result<(), String> {
        self.admit(generation)?;self.suspended=false;Ok(())
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn stale_surface_cannot_resume_a_later_native_window_lifetime() {
        let mut s=Lifetime::default();let old=s.suspend().unwrap();
        assert_eq!(s.suspend().unwrap(),old);s.resume(old).unwrap();
        assert!(s.resume(old).is_err());let current=s.suspend().unwrap();
        assert!(current>old);assert!(s.resume(old).is_err());assert!(s.suspended());
        s.resume(current).unwrap();assert!(!s.suspended());
    }
}
