//! Device-local presentation policy. Never participates in world, package or save identity.
use std::ffi::OsString;

#[derive(Default, Debug, PartialEq, Eq, Clone, Copy)]
pub enum Tier {
    Low,
    Medium,
    #[default]
    High,
}

impl Tier {
    pub fn from_args(args: &[OsString]) -> Result<Self, String> {
        let mut selected = None;
        for (index, flag) in args.iter().enumerate() {
            if flag
                .to_str()
                .is_some_and(|v| v.starts_with("--render-quality="))
            {
                return Err("RENDER_QUALITY_SELECTION".into());
            }
            if flag != "--render-quality" {
                continue;
            }
            if selected.is_some() {
                return Err("RENDER_QUALITY_SELECTION".into());
            }
            selected = Some(match args.get(index + 1).and_then(|v| v.to_str()) {
                Some("low") => Self::Low,
                Some("medium") => Self::Medium,
                Some("high") => Self::High,
                _ => return Err("RENDER_QUALITY_SELECTION".into()),
            });
        }
        Ok(selected.unwrap_or_default())
    }
    pub fn name(self) -> &'static str {
        match self {
            Self::Low => "low",
            Self::Medium => "medium",
            Self::High => "high",
        }
    }
    pub fn shadow_limit(self) -> u32 {
        match self {
            Self::Low => 512,
            Self::Medium => 1024,
            Self::High => 2048,
        }
    }
    pub fn capture_extent(self, axis: u32) -> u32 {
        axis.div_ceil(if self == Self::Low { 4 } else { 2 })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn strict_session_selection_and_cost() {
        let parse = |s: &str| {
            Tier::from_args(&s.split_whitespace().map(OsString::from).collect::<Vec<_>>())
        };
        assert_eq!(parse("").unwrap(), Tier::High);
        for (s, tier, shadow, width) in [
            ("low", Tier::Low, 512, 321),
            ("medium", Tier::Medium, 1024, 641),
            ("high", Tier::High, 2048, 641),
        ] {
            assert_eq!(parse(&format!("--render-quality {s}")).unwrap(), tier);
            assert_eq!(
                (tier.shadow_limit(), tier.capture_extent(1281)),
                (shadow, width)
            );
        }
        for s in [
            "--render-quality",
            "--render-quality ultra",
            "--render-quality=low",
            "--render-quality low --render-quality high",
        ] {
            assert_eq!(parse(s).unwrap_err(), "RENDER_QUALITY_SELECTION");
        }
    }
}
