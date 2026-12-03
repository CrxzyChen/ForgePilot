//! UI owns the committed UTF-8 document and byte-boundary selection, never IME state.
pub const LIMIT: usize = 16_384;
#[derive(Debug, Default)]
pub struct Document {
    text: String,
    selection: std::ops::Range<usize>,
}
impl Document {
    pub fn text(&self) -> &str {
        &self.text
    }
    pub fn selection(&self) -> std::ops::Range<usize> {
        self.selection.clone()
    }
    pub fn select(&mut self, range: std::ops::Range<usize>) -> Result<(), &'static str> {
        if range.start > range.end
            || !self.text.is_char_boundary(range.start)
            || !self.text.is_char_boundary(range.end)
        {
            return Err("TEXT_SELECTION_BOUNDARY");
        }
        self.selection = range;
        Ok(())
    }
    pub fn selected(&self) -> &str {
        &self.text[self.selection.clone()]
    }
    pub fn replace(&mut self, text: &str) -> Result<(), &'static str> {
        if text.chars().any(|c| c.is_control())
            || self.text.len() - self.selection.len() + text.len() > LIMIT
        {
            return Err("TEXT_DOCUMENT_LIMIT");
        }
        let caret = self.selection.start + text.len();
        self.text.replace_range(self.selection.clone(), text);
        self.selection = caret..caret;
        Ok(())
    }
    pub fn backspace(&mut self) -> Result<(), &'static str> {
        if self.selection.is_empty() && self.selection.start > 0 {
            self.selection.start = self.text[..self.selection.start]
                .char_indices()
                .next_back()
                .unwrap()
                .0;
        }
        self.replace("")
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn utf8_selection_and_bounded_atomic_edits() {
        let mut d = Document::default();
        d.replace("中文🙂").unwrap();
        assert_eq!(d.select(1..3), Err("TEXT_SELECTION_BOUNDARY"));
        assert_eq!(d.text(), "中文🙂");
        d.select(3..6).unwrap();
        assert_eq!(d.selected(), "文");
        d.replace("字").unwrap();
        assert_eq!(d.text(), "中字🙂");
        d.select(10..10).unwrap();
        d.backspace().unwrap();
        assert_eq!(d.text(), "中字");
        assert_eq!(d.replace(&"x".repeat(LIMIT)), Err("TEXT_DOCUMENT_LIMIT"));
        assert_eq!(d.text(), "中字");
    }
}
