//! Version dispatch only. Project/Player admission is deliberately independent.
use crate::ui::projection::Fields;
use crate::projection::draw::RenderItem;
use ai_game_ui::interaction::{Input, Routed};
use serde_json::Value;
use std::{collections::BTreeMap, path::Path};

pub enum UiContext {
    V1(Box<crate::ui::legacy::Ui>),
    V2(Box<crate::ui::styled::Ui>),
}
impl UiContext {
    /// Capture interaction-owned derived state; all rasterization stays with its painter.
    pub fn paint_frame(&mut self) -> Result<PaintFrame, String> {
        let _phase = crate::observation::scope("ui.paint-snapshot");
        match self {
            Self::V1(ui) => Ok(PaintFrame::V1(ui.paint_input(), ui.detach_painter())),
            Self::V2(ui) => Ok(PaintFrame::V2(ui.paint_input()?, ui.detach_painter()?)),
        }
    }
    pub fn painted(&mut self, report: Value) {
        match self {
            Self::V1(ui) => ui.painted(report),
            Self::V2(ui) => ui.painted(report),
        }
    }
    pub fn open<F: crate::ui::files::ImageFiles>(program: &Value, root: &Path, observe: bool) -> Result<Option<Self>, String> {
        let mut result = if matches!(program.pointer("/ui/version").and_then(Value::as_str),Some("native-ui-bundle/3"|"native-ui-bundle/4"))
        {
            Some(Self::V2(Box::new(crate::ui::styled::Ui::open::<F>(
                program, root, observe,
            )?)))
        } else {
            crate::ui::legacy::Ui::open(program)?.map(|ui| Self::V1(Box::new(ui)))
        };
        if let Some(ui) = &mut result {
            match ui {
                Self::V1(u) => u.require_presentation(),
                Self::V2(u) => u.require_presentation(),
            };
        }
        Ok(result)
    }
    pub fn accessibility(&self)->Option<ai_game_core::accessibility::Tree>{match self{Self::V1(u)=>u.accessibility(),Self::V2(u)=>u.accessibility()}}
    pub fn thumb_hit(&self, point: [f64; 2], action: Option<&str>) -> ai_game_interaction::thumb_controls::Hit<'_> {
        match self { Self::V1(ui) => ui.thumb_hit(point, action), Self::V2(ui) => ui.thumb_hit(point, action) }
    }
    pub fn set_stick_visual(&mut self, visual: Option<(&str, [f64; 2])>) -> bool {
        match self { Self::V1(_) => false, Self::V2(ui) => ui.set_stick_visual(visual) }
    }
    pub fn accessible_focus(&mut self,r:&ai_game_core::accessibility::Request)->Result<(),String>{match self{Self::V1(u)=>u.accessible_focus(r),Self::V2(u)=>u.accessible_focus(r)}}
    pub fn target(&self, node: &str, session: &str) -> ai_game_runtime::input::UiTarget {
        match self {
            Self::V1(u) => u.target(node, session),
            Self::V2(u) => u.target(node, session),
        }
    }
    pub fn presented(
        &mut self,
        view: &ai_game_interaction::ui::View,
    ) -> Result<bool, String> {
        match self {
            Self::V1(u) => u.presented(view),
            Self::V2(u) => u.presented(view),
        }
    }
    pub fn commit(&mut self, rows: &BTreeMap<(String, String), Fields>) -> Result<bool, String> {
        let _phase = crate::observation::scope("ui.commit");
        match self {
            Self::V1(ui) => ui.commit(rows),
            Self::V2(ui) => ui.commit(rows),
        }
    }
    pub fn resize(&mut self, physical: [u32; 2], scale: f64) -> Result<(), String> {
        let _phase = crate::observation::scope("ui.viewport");
        match self {
            Self::V1(ui) => ui.resize(physical, scale),
            Self::V2(ui) => ui.resize(physical, scale),
        }
    }
    pub fn input(&mut self, input: Input) -> Result<(Routed, Option<String>), String> {
        let _phase = crate::observation::scope("ui.input-hit-test");
        match self {
            Self::V1(ui) => ui.input(input),
            Self::V2(ui) => ui.input(input),
        }
    }
    pub fn wheel(&mut self, point: [f64; 2], delta: f64, unit: u8) -> Result<bool, String> {
        let _phase = crate::observation::scope("ui.scroll-layout");
        match self {
            Self::V1(ui) => ui.wheel(point, delta, unit),
            Self::V2(ui) => ui.wheel(point, delta, unit),
        }
    }
    pub fn append(&mut self, items: &mut Vec<RenderItem>) -> Result<(), String> {
        match self {
            Self::V1(ui) => ui.append(items),
            Self::V2(ui) => ui.append(items),
        }
    }
    pub fn report(&self) -> Value {
        match self {
            Self::V1(ui) => ui.report(),
            Self::V2(ui) => ui.report(),
        }
    }
    pub fn close(self) -> Result<Value, String> {
        match self {
            Self::V1(ui) => {
                let mut report = ui.report();
                drop(ui);
                report["closed"] = Value::Bool(true);
                Ok(report)
            }
            Self::V2(mut ui) => {
                ui.close()?;
                Ok(ui.report())
            }
        }
    }
}
pub enum PaintFrame {
    V1(
        crate::ui::legacy::PaintInput,
        Option<crate::ui::legacy::Painter>,
    ),
    V2(
        crate::ui::styled::PaintInput,
        Option<crate::ui::styled::Painter>,
    ),
}
pub enum PaintOwner {
    V1(crate::ui::legacy::Painter),
    V2(crate::ui::styled::Painter),
}
impl PaintFrame {
    /// A coalesced capture retains the one-time painter transfer. A lifecycle
    /// barrier must retire it before a different UI version can be installed.
    pub fn inherit_owner(&mut self, old: Self) -> Result<(), String> {
        match (self, old) {
            (Self::V1(_, next), Self::V1(_, previous)) => {
                if next.is_some() && previous.is_some() {
                    return Err("NATIVE_UI_PAINT_REPLACEMENT_BOUNDARY".into());
                }
                if next.is_none() {
                    *next = previous;
                }
            }
            (Self::V2(_, next), Self::V2(_, previous)) => {
                if next.is_some() && previous.is_some() {
                    return Err("NATIVE_UI_PAINT_REPLACEMENT_BOUNDARY".into());
                }
                if next.is_none() {
                    *next = previous;
                }
            }
            _ => return Err("NATIVE_UI_PAINT_OWNER_VERSION".into()),
        }
        Ok(())
    }
    pub fn stamp(&self) -> PaintStamp {
        match self {
            Self::V1(input, _) => PaintStamp::V1(input.clone()),
            Self::V2(input, _) => PaintStamp::V2(input.clone()),
        }
    }
    pub fn append(
        self,
        owner: &mut Option<PaintOwner>,
        items: &mut Vec<RenderItem>,
    ) -> Result<(), String> {
        match self {
            Self::V1(input, initial) => {
                if let Some(painter) = initial {
                    if owner.is_some() {
                        return Err("NATIVE_UI_PAINT_REPLACEMENT_BOUNDARY".into());
                    }
                    *owner = Some(PaintOwner::V1(painter));
                }
                let Some(PaintOwner::V1(painter)) = owner else {
                    return Err("NATIVE_UI_PAINT_OWNER_VERSION".into());
                };
                painter.append(input, items)
            }
            Self::V2(input, initial) => {
                if let Some(painter) = initial {
                    if owner.is_some() {
                        return Err("NATIVE_UI_PAINT_REPLACEMENT_BOUNDARY".into());
                    }
                    *owner = Some(PaintOwner::V2(painter));
                }
                let Some(PaintOwner::V2(painter)) = owner else {
                    return Err("NATIVE_UI_PAINT_OWNER_VERSION".into());
                };
                painter.append(input, items)
            }
        }
    }
}
pub enum PaintStamp {
    V1(crate::ui::legacy::PaintInput),
    V2(crate::ui::styled::PaintInput),
}
impl PaintStamp {
    pub fn same(&self, other: &Self) -> bool {
        match (self, other) {
            (Self::V1(a), Self::V1(b)) => a.same(b),
            (Self::V2(a), Self::V2(b)) => a.same(b),
            _ => false,
        }
    }
}
impl PaintOwner {
    pub fn view(&self) -> Option<ai_game_interaction::ui::View> {
        match self {
            Self::V1(p) => p.view(),
            Self::V2(p) => p.view(),
        }
    }

    pub fn report(&self) -> Value {
        match self {
            Self::V1(p) => p.report(),
            Self::V2(p) => p.report(),
        }
    }
    pub fn close(mut self) -> Result<Value, String> {
        if let Self::V2(p) = &mut self {
            p.close()?;
        }
        Ok(self.report())
    }
}
