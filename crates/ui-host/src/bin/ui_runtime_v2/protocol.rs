use ai_game_ui::{
    Rect,
    document_v2::retained::{Delta, RetainedLayout},
    interaction::{Input, Key},
    session::StatePatch,
};
use serde::Deserialize;
use serde_json::{Value, json, value::RawValue};
use std::collections::BTreeSet;

const SAFE_INTEGER: u64 = 9_007_199_254_740_991;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Request {
    protocol: String,
    command: Box<RawValue>,
}

#[derive(Deserialize)]
struct Operation {
    op: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Open {
    op: String,
    session: String,
    document: Box<RawValue>,
    viewport: [f64; 2],
    observe_work: bool,
    #[serde(default)]
    presentation: Presentation,
}

#[derive(Default, Clone, Copy, Deserialize)]
enum Presentation {
    #[default]
    #[serde(skip)]
    Legacy,
    #[serde(rename = "native-ui-paint-state/1")]
    Paint,
    #[serde(rename = "native-ui-project-paint/1")]
    Project,
}

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "snake_case", deny_unknown_fields)]
enum Command {
    Snapshot {
        session: String,
        revision: u64,
    },
    Observe {
        session: String,
        revision: u64,
        ids: Vec<String>,
    },
    Resize {
        session: String,
        revision: u64,
        viewport: [f64; 2],
    },
    Wheel {
        session: String,
        revision: u64,
        point: [f64; 2],
        delta: f64,
        unit: u8,
    },
    Scroll {
        session: String,
        revision: u64,
        id: String,
        offset: f64,
    },
    Patch {
        session: String,
        revision: u64,
        id: String,
        text: Option<String>,
        visible: Option<bool>,
        enabled: Option<bool>,
    },
    PatchBatch {
        session: String,
        revision: u64,
        patches: Vec<PatchEntry>,
    },
    PatchDocument {
        session: String,
        revision: u64,
        patches: Vec<PatchEntry>,
    },
    Input {
        session: String,
        revision: u64,
        event: Event,
    },
    Close {
        session: String,
        revision: u64,
    },
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct PatchEntry {
    id: String,
    text: Option<String>,
    visible: Option<bool>,
    enabled: Option<bool>,
}

impl PatchEntry {
    fn take(&mut self) -> (&str, StatePatch) {
        (
            &self.id,
            StatePatch {
                text: self.text.take(),
                visible: self.visible,
                enabled: self.enabled,
            },
        )
    }
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
enum Event {
    PointerDown { point: [f64; 2] },
    PointerUp { point: [f64; 2] },
    KeyDown { key: Key, shift: bool },
    KeyUp { key: Key },
    Blur,
}
impl Event {
    fn input(self) -> Result<Input, String> {
        if let Self::PointerDown { point } | Self::PointerUp { point } = &self
            && point
                .iter()
                .any(|v| !v.is_finite() || v.abs() > 1_000_000_000.0)
        {
            return Err("NATIVE_UI_INPUT".into());
        }
        Ok(match self {
            Self::PointerDown { point } => Input::PointerDown(point),
            Self::PointerUp { point } => Input::PointerUp(point),
            Self::KeyDown { key, shift } => Input::KeyDown { key, shift },
            Self::KeyUp { key } => Input::KeyUp(key),
            Self::Blur => Input::Blur,
        })
    }
}

struct Live {
    id: String,
    revision: u64,
    ui: RetainedLayout,
    presentation: Presentation,
    project: Option<super::project_fonts::Project>,
}

#[derive(Default)]
pub(super) struct Process {
    live: Option<Live>,
    used: BTreeSet<String>,
    fonts: Option<super::project_fonts::Pending>,
}

fn viewport(size: [f64; 2]) -> Result<Rect, String> {
    Rect::new(0.0, 0.0, size[0], size[1]).map_err(|_| "NATIVE_UI_VIEWPORT".into())
}

impl Live {
    fn painted(&self, mut reply: Value) -> Result<Value, String> {
        if matches!(self.presentation, Presentation::Paint) {
            reply["paint"] = json!({"version":"native-ui-paint-state/1",
                "pressed":self.ui.pressed(),"theme":self.ui.theme()});
        }
        if let Some(project) = &self.project {
            let raster = project.raster(self.ui.nodes(), &reply)?;
            reply["paint"] = json!({"version":"native-ui-project-paint/1", "pressed":self.ui.pressed(),"theme":self.ui.theme(),"raster":raster});
        }
        Ok(reply)
    }
    fn next(&self) -> Result<u64, String> {
        self.revision
            .checked_add(1)
            .filter(|v| *v <= SAFE_INTEGER)
            .ok_or_else(|| "NATIVE_UI_REVISION_EXHAUSTED".into())
    }

    /// Protocol2 revisions order successful mutating commands, including held
    /// input and offscreen writes. Read operations preserve revision/work.
    fn committed(&mut self, next: u64, delta: &Delta) -> Result<Value, String> {
        self.revision = next;
        self.painted(json!({"revision":next,"delta":{"updates":delta.updates,"removed":delta.removed,"order":delta.order},
            "focus":self.ui.focused(),"work":self.ui.work()}))
    }

    fn input(&mut self, event: Event) -> Result<Value, String> {
        let next = self.next()?;
        let (routed, delta) = self
            .ui
            .route(event.input()?)
            .map_err(|e| format!("NATIVE_UI_INPUT: {e:?}"))?;
        let mut reply = self.committed(next, &delta)?;
        reply["routed"] = json!(routed);
        Ok(reply)
    }

    fn wheel(&mut self, point: [f64; 2], delta: f64, unit: u8) -> Result<Value, String> {
        let next = self.next()?;
        let (consumed, delta) = self
            .ui
            .wheel(point, delta, unit)
            .map_err(|e| format!("NATIVE_UI_WHEEL: {e:?}"))?;
        let mut reply = self.committed(next, &delta)?;
        reply["consumed"] = json!(consumed);
        Ok(reply)
    }
}

impl Process {
    pub(super) fn request(&mut self, bytes: &[u8]) -> Result<Value, String> {
        let request: Request = serde_json::from_slice(bytes).map_err(|_| "NATIVE_UI_REQUEST")?;
        if request.protocol != "native-ui-session/2" {
            return Err("NATIVE_UI_PROTOCOL".into());
        }
        let raw = request.command.get();
        let operation: Operation = serde_json::from_str(raw).map_err(|_| "NATIVE_UI_REQUEST")?;
        if operation.op == "project_fonts" {
            if self.live.is_some() || self.fonts.is_some() {
                return Err("NATIVE_UI_ALREADY_OPEN".into());
            }
            self.fonts = Some(super::project_fonts::Pending::new(
                serde_json::from_str(raw).map_err(|_| "NATIVE_UI_REQUEST")?,
            )?);
            return Ok(json!({"accepted":true}));
        }
        if operation.op == "project_font_chunk" {
            self.fonts
                .as_mut()
                .ok_or("NATIVE_UI_PROJECT_FONTS")?
                .append(serde_json::from_str(raw).map_err(|_| "NATIVE_UI_REQUEST")?)?;
            return Ok(json!({"accepted":true}));
        }
        if operation.op == "open" || operation.op == "open_project" {
            let open: Open = serde_json::from_str(raw).map_err(|_| "NATIVE_UI_REQUEST")?;
            if (open.op == "open_project") != matches!(open.presentation, Presentation::Project) {
                return Err("NATIVE_UI_REQUEST".into());
            }
            self.open(
                open.session,
                &open.document,
                open.viewport,
                open.observe_work,
                open.presentation,
            )
        } else {
            self.dispatch(serde_json::from_str(raw).map_err(|_| "NATIVE_UI_REQUEST")?)
        }
    }

    fn live(&mut self, session: &str, revision: u64) -> Result<&mut Live, String> {
        let live = self.live.as_mut().ok_or("NATIVE_UI_SESSION")?;
        if live.id != session {
            return Err("NATIVE_UI_SESSION".into());
        }
        if revision > SAFE_INTEGER || revision != live.revision {
            return Err("NATIVE_UI_REVISION".into());
        }
        Ok(live)
    }

    fn open(
        &mut self,
        session: String,
        document: &RawValue,
        size: [f64; 2],
        observe_work: bool,
        presentation: Presentation,
    ) -> Result<Value, String> {
        if self.live.is_some() {
            return Err("NATIVE_UI_ALREADY_OPEN".into());
        }
        if !session.starts_with("ui-session:")
            || session.len() <= 11
            || session.len() > 256
            || session.chars().any(char::is_control)
        {
            return Err("NATIVE_UI_SESSION".into());
        }
        if self.used.contains(&session) || self.used.len() >= 4096 {
            return Err("NATIVE_UI_SESSION_REUSED_OR_EXHAUSTED".into());
        }
        // Preserve raw source bytes and duplicate fields through typed admission.
        let project = if matches!(presentation, Presentation::Project) {
            let fonts = self
                .fonts
                .take()
                .ok_or("NATIVE_UI_PROJECT_FONTS")?
                .finish()?;
            let value: Value =
                serde_json::from_str(document.get()).map_err(|_| "NATIVE_UI_SOURCE")?;
            let missing = serde_json::from_value(value["font"]["missingGlyph"].clone())
                .map_err(|_| "NATIVE_UI_SOURCE")?;
            for node in value["nodes"].as_array().ok_or("NATIVE_UI_SOURCE")? {
                fonts.missing(node["text"].as_str().ok_or("NATIVE_UI_SOURCE")?, missing)?;
            }
            Some(super::project_fonts::Project::new(fonts, missing))
        } else {
            if self.fonts.is_some() {
                return Err("NATIVE_UI_PROJECT_FONTS".into());
            }
            None
        };
        let ui = RetainedLayout::new(
            document.get().as_bytes(),
            viewport(size)?,
            observe_work,
            |face, reject| match &project {
                Some(p) => p.fonts.metrics(face, reject),
                None => ai_game_text::select_metrics(face, reject),
            },
        )
        .map_err(|e| format!("NATIVE_UI_SOURCE: {e:?}"))?;
        let reply = json!({"session":session,"revision":0,"nodes":ui.nodes(),"focus":ui.focused(),"work":ui.work()});
        self.used.insert(session.clone());
        let live = Live {
            id: session,
            revision: 0,
            ui,
            presentation,
            project,
        };
        let reply = live.painted(reply)?;
        self.live = Some(live);
        Ok(reply)
    }

    fn patches(
        &mut self,
        session: &str,
        revision: u64,
        patches: &mut [PatchEntry],
        whole_document: bool,
    ) -> Result<Value, String> {
        let live = self.live(session, revision)?;
        let next = live.next()?;
        let delta = if whole_document {
            live.ui
                .patch_document_states(patches.iter_mut().map(PatchEntry::take))
        } else {
            live.ui
                .patch_states(patches.iter_mut().map(PatchEntry::take))
        }
        .map_err(|e| format!("NATIVE_UI_PATCH: {e:?}"))?;
        live.committed(next, &delta)
    }

    fn dispatch(&mut self, command: Command) -> Result<Value, String> {
        let whole_document = matches!(&command, Command::PatchDocument { .. });
        match command {
            Command::Snapshot { session, revision } => {
                let live = self.live(&session, revision)?;
                live.painted(json!({"revision":revision,"nodes":live.ui.nodes(),"focus":live.ui.focused(),"work":live.ui.work()}))
            }
            Command::Observe {
                session,
                revision,
                ids,
            } => {
                let live = self.live(&session, revision)?;
                let nodes = live
                    .ui
                    .observe(&ids)
                    .map_err(|e| format!("NATIVE_UI_OBSERVATION: {e:?}"))?;
                Ok(json!({"revision":revision,"nodes":nodes}))
            }
            Command::Resize {
                session,
                revision,
                viewport: size,
            } => {
                let live = self.live(&session, revision)?;
                let next = live.next()?;
                let delta = live
                    .ui
                    .resize(viewport(size)?)
                    .map_err(|e| format!("NATIVE_UI_LAYOUT: {e:?}"))?;
                live.committed(next, &delta)
            }
            Command::Scroll {
                session,
                revision,
                id,
                offset,
            } => {
                let live = self.live(&session, revision)?;
                let next = live.next()?;
                let delta = live
                    .ui
                    .scroll(&id, offset)
                    .map_err(|e| format!("NATIVE_UI_SCROLL: {e:?}"))?;
                live.committed(next, &delta)
            }
            Command::Wheel {
                session,
                revision,
                point,
                delta,
                unit,
            } => self.live(&session, revision)?.wheel(point, delta, unit),
            Command::Input {
                session,
                revision,
                event,
            } => self.live(&session, revision)?.input(event),
            Command::Patch {
                session,
                revision,
                id,
                text,
                visible,
                enabled,
            } => self.patches(
                &session,
                revision,
                &mut [PatchEntry {
                    id,
                    text,
                    visible,
                    enabled,
                }],
                false,
            ),
            Command::PatchBatch {
                session,
                revision,
                mut patches,
            }
            | Command::PatchDocument {
                session,
                revision,
                mut patches,
            } => self.patches(&session, revision, &mut patches, whole_document),
            Command::Close { session, revision } => {
                self.live(&session, revision)?;
                // Drop all source, retained members, counters and held input.
                self.live = None;
                Ok(json!({"closed":true}))
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn safe_revision_exhaustion_preserves_state_and_still_allows_close() {
        let source = serde_json::value::to_raw_value(&super::super::tests::source()).unwrap();
        let mut process = Process::default();
        process
            .open(
                "ui-session:test".into(),
                &source,
                [1280.0, 720.0],
                true,
                Presentation::Legacy,
            )
            .unwrap();
        let live = process.live.as_mut().unwrap();
        live.revision = SAFE_INTEGER;
        let before =
            json!({"nodes":live.ui.nodes(),"work":live.ui.work(),"focus":live.ui.focused()});
        for command in [
            Command::Input {
                session: "ui-session:test".into(),
                revision: SAFE_INTEGER,
                event: Event::PointerDown {
                    point: [20.0, 30.0],
                },
            },
            Command::Patch {
                session: "ui-session:test".into(),
                revision: SAFE_INTEGER,
                id: "row:0".into(),
                text: Some("not applied".into()),
                visible: None,
                enabled: None,
            },
        ] {
            assert_eq!(
                process.dispatch(command).unwrap_err(),
                "NATIVE_UI_REVISION_EXHAUSTED"
            );
        }
        let live = process.live.as_ref().unwrap();
        assert_eq!(
            json!({"nodes":live.ui.nodes(),"work":live.ui.work(),"focus":live.ui.focused()}),
            before
        );
        assert!(
            process
                .dispatch(Command::Close {
                    session: "ui-session:test".into(),
                    revision: SAFE_INTEGER
                })
                .is_ok()
        );
        assert!(process.live.is_none());
    }
}
