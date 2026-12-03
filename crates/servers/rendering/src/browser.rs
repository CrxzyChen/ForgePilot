//! Explicit canvas-rectangles/1 backend. CPU draw admission remains in Rendering;
//! Platform consumes the bounded binary packet and owns the actual canvas.
use serde_json::Value;
pub const STRIDE: usize = 12;
pub const MAX_RECTS: usize = 128;
#[derive(Debug)]
pub struct Rectangle { transform: [f64; 6], size: [f64; 2], color: [f64; 4] }
impl Rectangle {
    pub fn color(text: &str) -> Result<[f64;4],String> {
        if !matches!(text.len(),7|9)||!text.starts_with('#')||!text.as_bytes()[1..].iter().all(u8::is_ascii_hexdigit){return Err("WEB_RENDER_COLOR_INVALID".into());}
        let mut color=[0.,0.,0.,1.];
        for (i,chunk) in text.as_bytes()[1..].chunks(2).enumerate(){color[i]=f64::from(u8::from_str_radix(std::str::from_utf8(chunk).unwrap(),16).unwrap())/255.;}Ok(color)
    }
    pub fn admit(transform: [f64; 6], value: &Value) -> Result<Self, String> {
        crate::native_shapes_selected::validate_value(value)?;
        if transform.iter().any(|v| !v.is_finite() || v.abs() > 1e7) {
            return Err("WEB_RENDER_TRANSFORM_LIMIT".into());
        }
        let text = value["color"].as_str().unwrap();
        let color=Self::color(text)?;
        Ok(Self { transform, size: [value["size"]["x"].as_f64().unwrap(), value["size"]["y"].as_f64().unwrap()], color })
    }
}
#[derive(Debug, Default)]
pub struct Canvas { packet: Vec<f64>, closed: bool, generation: u64 }
impl Canvas {
    pub fn replace(&mut self, rectangles: &[Rectangle], clear:[f64;4]) -> Result<(), String> {
        if self.closed { return Err("WEB_RENDER_CLOSED".into()); }
        if clear.iter().any(|v|!v.is_finite()||!(0.0..=1.0).contains(v)){return Err("WEB_RENDER_COLOR_INVALID".into());}
        if rectangles.len() > MAX_RECTS { return Err("WEB_RENDER_CAPACITY".into()); }
        self.packet.clear();
        self.packet.reserve(4+rectangles.len() * STRIDE);self.packet.extend(clear);
        for r in rectangles { self.packet.extend(r.transform); self.packet.extend(r.size); self.packet.extend(r.color); }
        self.generation = self.generation.checked_add(1).ok_or("WEB_RENDER_GENERATION")?;
        Ok(())
    }
    pub fn packet(&self) -> &[f64] { &self.packet }
    pub fn generation(&self) -> u64 { self.generation }
    pub fn close(&mut self) { self.packet = Vec::new(); self.closed = true; }
}
