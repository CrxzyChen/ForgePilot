//! Per-view focus/composition and delivery watermark. No document or OS ownership.
pub const CONTRACT: u32 = 1;
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Ticket(u64);
#[derive(Debug, PartialEq, Eq)]
pub enum Event {
    Enabled,
    Disabled,
    Preedit(String, Option<(usize, usize)>),
    Commit(String),
    KeyText(String),
}
#[derive(Default, Debug)]
pub struct Session {
    epoch: u64,
    focused: bool,
    ime: bool,
    watermark: u64,
    preedit: String,
    range: Option<(usize, usize)>,
    captured: bool,
}
impl Session {
    pub fn focus(&mut self) -> Ticket {
        if self.focused {
            return Ticket(self.epoch);
        }
        self.blur();
        self.focused = true;
        Ticket(self.epoch)
    }
    pub fn blur(&mut self) {
        self.epoch += 1;
        self.focused = false;
        self.ime = false;
        self.preedit.clear();
        self.range = None;
        self.captured = false;
    }
    pub fn ticket(&self) -> Option<Ticket> {
        self.focused.then_some(Ticket(self.epoch))
    }
    pub fn preedit(&self) -> (&str, Option<(usize, usize)>) {
        (&self.preedit, self.range)
    }
    pub fn capture(&mut self, acquired: bool) {
        self.captured = self.focused && acquired;
    }
    pub fn captured(&self) -> bool {
        self.captured
    }
    pub fn accept(
        &mut self,
        ticket: Ticket,
        sequence: u64,
        event: Event,
    ) -> Result<Option<String>, &'static str> {
        if !self.focused || ticket != Ticket(self.epoch) || sequence <= self.watermark {
            return Ok(None);
        }
        self.watermark = sequence;
        match event {
            Event::Enabled => self.ime = true,
            Event::Disabled => {
                self.ime = false;
                self.preedit.clear();
                self.range = None;
            }
            Event::Preedit(text, range) if self.ime => {
                if text.chars().any(char::is_control) {
                    return Err("TEXT_COMPOSITION_TEXT");
                }
                if text.len() > ai_game_ui::edit::LIMIT
                    || range.is_some_and(|(a, b)| {
                        a > b || !text.is_char_boundary(a) || !text.is_char_boundary(b)
                    })
                {
                    return Err("TEXT_COMPOSITION_BOUNDARY");
                }
                self.preedit = text;
                self.range = range;
            }
            Event::Commit(text) if self.ime => {
                if text.len() > ai_game_ui::edit::LIMIT {
                    return Err("TEXT_COMPOSITION_LIMIT");
                }
                self.preedit.clear();
                self.range = None;
                return Ok(Some(text));
            }
            Event::KeyText(text) if self.preedit.is_empty() => {
                if text.len() > ai_game_ui::edit::LIMIT {
                    return Err("TEXT_COMPOSITION_LIMIT");
                }
                return Ok(Some(text));
            }
            _ => {}
        }
        Ok(None)
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn chinese_composition_focus_cancel_and_duplicate_delivery() {
        let mut s = Session::default();
        let a = s.focus();
        s.accept(a, 1, Event::Enabled).unwrap();
        assert_eq!(
            s.accept(a, 2, Event::Preedit("中文".into(), Some((0, 6))))
                .unwrap(),
            None
        );
        assert_eq!(s.preedit(), ("中文", Some((0, 6))));
        assert_eq!(s.focus(), a);
        assert_eq!(s.preedit(), ("中文", Some((0, 6))));
        assert_eq!(s.accept(a, 3, Event::KeyText("x".into())).unwrap(), None);
        assert_eq!(
            s.accept(a, 4, Event::Commit("中文".into())).unwrap(),
            Some("中文".into())
        );
        assert_eq!(s.accept(a, 4, Event::Commit("中文".into())).unwrap(), None);
        s.capture(true);
        s.blur();
        assert!(!s.captured());
        assert_eq!(s.preedit(), ("", None));
        let b = s.focus();
        assert_eq!(s.accept(a, 5, Event::Commit("旧".into())).unwrap(), None);
        assert_eq!(s.accept(b, 6, Event::Commit("旧".into())).unwrap(), None);
        s.accept(b, 7, Event::Enabled).unwrap();
        assert_eq!(
            s.accept(b, 8, Event::Preedit("中".into(), Some((1, 3)))),
            Err("TEXT_COMPOSITION_BOUNDARY")
        );
        s.accept(b, 9, Event::Preedit("中".into(), Some((0, 3))))
            .unwrap();
        s.accept(b, 10, Event::Disabled).unwrap();
        assert_eq!(s.preedit(), ("", None));
        assert_eq!(
            s.accept(b, 11, Event::KeyText("字".into())).unwrap(),
            Some("字".into())
        );
    }
}

/// OS-produced printable text accepts AltGr (Ctrl+Alt), while shortcut modifiers
/// remain separate. This never derives Unicode from a physical binding.
pub fn key_text_allowed(control: bool, alt: bool, super_key: bool) -> bool {
    !super_key && ((!control && !alt) || (control && alt))
}
#[cfg(test)]
mod keyboard_tests {
    use super::*;
    #[test]
    fn os_unicode_text_with_altgr_is_not_mistaken_for_copy_shortcut() {
        let mut s = Session::default();
        let t = s.focus();
        s.accept(t, 1, Event::Enabled).unwrap();
        assert!(key_text_allowed(false, false, false));
        assert!(key_text_allowed(true, true, false));
        assert!(!key_text_allowed(true, false, false));
        assert!(!key_text_allowed(false, true, false));
        assert!(!key_text_allowed(false, false, true));
        let unicode = if key_text_allowed(true, true, false) {
            s.accept(t, 2, Event::KeyText("@€".into())).unwrap()
        } else {
            None
        };
        assert_eq!(unicode, Some("@€".into()));
    }
}
