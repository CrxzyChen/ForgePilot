//! OS mobile facts, bounded callback ingress and private application roots.
//! Application decides pause/resume; Servers keep all domain state.
use ai_game_platform_api::mobile::{Access, Error, Event, Permission, EVENT_CAPACITY, EVENTS_PER_POLL};
use std::{collections::VecDeque, path::{Path, PathBuf}, sync::{Mutex, OnceLock}};

#[cfg(target_os = "android")]
pub mod android;
#[cfg(target_os = "ios")]
pub mod ios;
pub mod package;
pub mod control;

#[derive(Debug, Clone)]
pub struct Roots {
    pub content: PathBuf,
    pub data: PathBuf,
}
impl Roots {
    pub fn checked(content: &Path, data: &Path) -> Result<Self, Error> {
        if !content.is_absolute() || !data.is_absolute() {
            return Err(Error::InvalidPath);
        }
        let content = content.canonicalize().map_err(|_| Error::InvalidPath)?;
        let data = data.canonicalize().map_err(|_| Error::InvalidPath)?;
        if content == data || content.starts_with(&data) || data.starts_with(&content) {
            return Err(Error::InvalidPath);
        }
        Ok(Self { content, data })
    }
}

#[derive(Debug, Default)]
pub struct Ingress {
    events: VecDeque<Event>,
    failed: Option<Error>,
    text_generation: u64,
    text_enabled: bool,
    closed: bool,
}
impl Ingress {
    pub fn text_focus(&mut self, enabled: bool) -> Result<u64, Error> {
        if self.closed { return Err(Error::Closed); }
        if self.text_enabled != enabled {
            self.text_generation = self.text_generation.checked_add(1).ok_or(Error::EventCapacity)?;
            self.text_enabled = enabled;
            self.events.retain(|e| !matches!(e, Event::Text { .. } | Event::Backspace { .. }));
        }
        Ok(self.text_generation)
    }
    pub fn push(&mut self, event: Event) -> Result<(), Error> {
        if self.closed { return Err(Error::Closed); }
        if let Some(error) = &self.failed { return Err(error.clone()); }
        // A continuous level only needs its latest sample between other OS events.
        // Keep lifecycle and input boundaries in their original order.
        if let (Event::SpeechOutputLevel(level), Some(Event::SpeechOutputLevel(previous))) =
            (&event, self.events.back_mut())
        {
            *previous = *level;
            return Ok(());
        }
        if matches!(event, Event::SpeechOutput {..})
            && let Some(previous @ Event::SpeechOutput {..}) = self.events.back_mut()
        {
            *previous = event;
            return Ok(());
        }
        if let Event::Text { generation, value } = &event {
            if !self.text_enabled || *generation != self.text_generation { return Ok(()); }
            if let Err(error) = ai_game_platform_api::mobile::validate_text(value) {
                self.failed = Some(error.clone()); return Err(error);
            }
        }
        if let Event::Backspace { generation } = &event {
            if !self.text_enabled || *generation != self.text_generation { return Ok(()); }
        }
        if self.events.len() == EVENT_CAPACITY {
            self.failed = Some(Error::EventCapacity); return Err(Error::EventCapacity);
        }
        self.events.push_back(event);
        Ok(())
    }
    pub fn poll(&mut self) -> Result<Vec<Event>, Error> {
        if self.closed { return Err(Error::Closed); }
        if let Some(error) = &self.failed { return Err(error.clone()); }
        Ok(self.events.drain(..self.events.len().min(EVENTS_PER_POLL)).collect())
    }
    pub fn close(&mut self) {
        self.closed = true; self.events.clear(); self.text_enabled = false;
    }
}

static ROOTS: OnceLock<Roots> = OnceLock::new();
static INGRESS: Mutex<Ingress> = Mutex::new(Ingress {
    events: VecDeque::new(), failed: None, text_generation: 0, text_enabled: false, closed: false,
});
pub const fn supported() -> bool { cfg!(any(target_os = "android", target_os = "ios")) }
pub fn install(roots: Roots) -> Result<(), Error> {
    if !supported() { return Err(Error::Unsupported); }
    ROOTS.set(roots).map_err(|_| Error::AlreadyInitialized)
}
pub fn roots() -> Result<&'static Roots, Error> { ROOTS.get().ok_or(Error::Uninitialized) }
pub fn push(event: Event) -> Result<(), Error> {
    INGRESS.lock().map_err(|_| Error::Closed)?.push(event)
}
pub fn ime(enabled: bool) -> Result<(), Error> {
    #[cfg(target_os="android")] { return android::ime(enabled); }
    #[cfg(target_os="ios")] { return ios::ime(enabled); }
    #[cfg(not(any(target_os="android",target_os="ios")))] { let _=enabled;Err(Error::Unsupported) }
}
pub fn audio(enabled: bool) -> Result<(), Error> {
    #[cfg(target_os="android")] { return android::audio(enabled); }
    #[cfg(target_os="ios")] { return ios::audio(enabled); }
    #[cfg(not(any(target_os="android",target_os="ios")))] { let _=enabled;Err(Error::Unsupported) }
}
pub fn poll() -> Result<Vec<Event>, Error> {
    #[cfg(target_os="ios")] ios::pump()?;
    INGRESS.lock().map_err(|_| Error::Closed)?.poll()
}
pub fn text_focus(enabled: bool) -> Result<u64, Error> {
    INGRESS.lock().map_err(|_| Error::Closed)?.text_focus(enabled)
}
pub fn close() { if let Ok(mut ingress) = INGRESS.lock() { ingress.close(); } }
pub fn permission(permission: Permission) -> Access {
    if !supported() || ROOTS.get().is_none() { return Access::Unsupported; }
    match permission {
        Permission::PrivateContent | Permission::PrivateStorage | Permission::AudioOutput => Access::Available,
        Permission::Microphone | Permission::Camera | Permission::Location | Permission::SharedStorage => Access::DeniedByContract,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use ai_game_platform_api::input::Ime;
    #[test]
    fn articulation_coalesces_atomically_and_preserves_the_final_release() {
        use ai_game_platform_api::mobile::SpeechViseme::*;
        let mut q = Ingress::default();
        for level in 0..=255 { q.push(Event::SpeechOutput { level, viseme: Spread }).unwrap(); }
        q.push(Event::Background).unwrap();
        q.push(Event::SpeechOutput { level: 0, viseme: Silent }).unwrap();
        assert_eq!(q.poll().unwrap(), vec![Event::SpeechOutput {level:255,viseme:Spread},
            Event::Background,Event::SpeechOutput {level:0,viseme:Silent}]);
    }
    #[test]
    fn meter_coalesces_without_crossing_lifecycle_events() {
        let mut q = Ingress::default();
        for level in 0..=255 { q.push(Event::SpeechOutputLevel(level)).unwrap(); }
        q.push(Event::Background).unwrap();
        q.push(Event::SpeechOutputLevel(0)).unwrap();
        assert_eq!(q.poll().unwrap(), vec![Event::SpeechOutputLevel(255), Event::Background, Event::SpeechOutputLevel(0)]);
    }
    #[test]
    fn mobile_ingress_bounds_generation_utf8_and_retirement() {
        let mut q=Ingress::default();let first=q.text_focus(true).unwrap();
        q.push(Event::Text{generation:first,value:Ime::Preedit("中文".into(),Some((0,6)))}).unwrap();
        q.text_focus(false).unwrap();let next=q.text_focus(true).unwrap();assert!(next>first);
        q.push(Event::Text{generation:first,value:Ime::Commit("stale".into())}).unwrap();
        assert_eq!(q.poll().unwrap().len(),0);
        assert_eq!(q.push(Event::Text{generation:next,value:Ime::Preedit("中".into(),Some((1,2)))}),Err(Error::InvalidText));
        assert_eq!(q.poll(),Err(Error::InvalidText));q.close();assert_eq!(q.poll(),Err(Error::Closed));
        let mut q=Ingress::default();for _ in 0..EVENT_CAPACITY {q.push(Event::Background).unwrap();}
        assert_eq!(q.poll().unwrap().len(),EVENTS_PER_POLL);
        for _ in 0..EVENTS_PER_POLL {q.push(Event::Foreground).unwrap();}
        assert_eq!(q.push(Event::Background),Err(Error::EventCapacity));assert_eq!(q.poll(),Err(Error::EventCapacity));
    }
}
