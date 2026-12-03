//! Prepared sprite surface, independent of the emitter that produced it.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SpriteSurface {
    pub uv: [f32; 4],
    pub next_uv: [f32; 4],
    pub blend: f32,
    pub lit: bool,
    pub additive: bool,
    pub medium: [f32; 4],
}
impl SpriteSurface {
    pub fn instance(self) -> [f32; 16] {
        [
            self.uv[0],
            self.uv[1],
            self.uv[2],
            self.uv[3],
            self.next_uv[0],
            self.next_uv[1],
            self.next_uv[2],
            self.next_uv[3],
            self.blend,
            if self.lit { 1. } else { 0. },
            0.,
            0.,
            self.medium[0],
            self.medium[1],
            self.medium[2],
            self.medium[3],
        ]
    }
    pub fn valid(self) -> bool {
        self.medium.iter().all(|v| v.is_finite())
            && [self.uv, self.next_uv].iter().all(|v| {
                v.iter().all(|n| n.is_finite() && (0. ..=1.).contains(n))
                    && v[2] > 0.
                    && v[3] > 0.
                    && v[0] + v[2] <= 1.000001
                    && v[1] + v[3] <= 1.000001
            })
            && self.blend.is_finite()
            && (0. ..=1.).contains(&self.blend)
    }
}
