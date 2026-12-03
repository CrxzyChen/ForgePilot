//! Internal host-facing text entry. UI owns text/selection; Interaction owns the
//! focus/composition session. This is not a new Game SDK widget contract.
#[derive(Default)]
pub struct TextEntry {
    pub document: ai_game_ui::edit::Document,
    pub input: ai_game_interaction::text::Session,
    candidate: [f64; 4],
}
impl TextEntry {
    pub fn candidate(&self) -> [f64; 4] {
        self.candidate
    }
    pub fn place(&mut self, rect: [f64; 4]) -> Result<(), &'static str> {
        if !rect
            .iter()
            .all(|v| v.is_finite() && v.abs() <= ai_game_ui::LIMIT)
            || rect[2] < 0.
            || rect[3] < 0.
        {
            return Err("TEXT_CANDIDATE_RECT");
        }
        self.candidate = rect;
        Ok(())
    }
    pub fn text(
        &mut self,
        sequence: u64,
        event: ai_game_interaction::text::Event,
    ) -> Result<bool, &'static str> {
        let Some(ticket) = self.input.ticket() else {
            return Ok(false);
        };
        if let Some(text) = self.input.accept(ticket, sequence, event)? {
            self.document.replace(&text)?;
            return Ok(true);
        }
        Ok(false)
    }
}
