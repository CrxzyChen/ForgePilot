//! One presentation session per process. No game simulation or OS window access.
use ai_game_ui::{
    Rect,
    interaction::{Input, Key},
    session::{Session, StatePatch},
};
use serde::Deserialize;
use serde_json::{Value, json};
use std::collections::BTreeSet;
use std::io::{self, BufRead, Read, Write};

const LIMIT: u64 = 4 * 1024 * 1024;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Request {
    protocol: String,
    command: Command,
}

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "snake_case", deny_unknown_fields)]
enum Command {
    Open {
        session: String,
        document: Value,
        viewport: [f64; 2],
    },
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
            self.id.as_str(),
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
impl From<Event> for Input {
    fn from(event: Event) -> Self {
        match event {
            Event::PointerDown { point } => Self::PointerDown(point),
            Event::PointerUp { point } => Self::PointerUp(point),
            Event::KeyDown { key, shift } => Self::KeyDown { key, shift },
            Event::KeyUp { key } => Self::KeyUp(key),
            Event::Blur => Self::Blur,
        }
    }
}
struct Live {
    id: String,
    revision: u64,
    ui: Session,
}
fn viewport(size: [f64; 2]) -> Result<Rect, String> {
    Rect::new(0.0, 0.0, size[0], size[1]).map_err(|_| "NATIVE_UI_VIEWPORT".into())
}
fn live<'a>(state: &'a mut Option<Live>, id: &str, revision: u64) -> Result<&'a mut Live, String> {
    let current = state.as_mut().ok_or("NATIVE_UI_SESSION")?;
    if current.id != id {
        return Err("NATIVE_UI_SESSION".into());
    }
    if current.revision != revision {
        return Err("NATIVE_UI_REVISION".into());
    }
    Ok(current)
}
fn validate_session_id(session: &str) -> Result<(), String> {
    if !session.starts_with("ui-session:")
        || session.len() <= 11
        || session.len() > 256
        || session.chars().any(char::is_control)
    {
        return Err("NATIVE_UI_SESSION".into());
    }
    Ok(())
}
fn open_session(
    state: &mut Option<Live>,
    used_ids: &mut BTreeSet<String>,
    session: &str,
    document: &Value,
    size: [f64; 2],
) -> Result<Value, String> {
    if state.is_some() {
        return Err("NATIVE_UI_ALREADY_OPEN".into());
    }
    if used_ids.contains(session) || used_ids.len() >= 4096 {
        return Err("NATIVE_UI_SESSION_REUSED_OR_EXHAUSTED".into());
    }
    validate_session_id(session)?;
    let ui = Session::new(
        &serde_json::to_vec(document).map_err(|_| "NATIVE_UI_SOURCE")?,
        viewport(size)?,
    )
    .map_err(|e| format!("NATIVE_UI_SOURCE: {e:?}"))?;
    used_ids.insert(session.to_owned());
    *state = Some(Live {
        id: session.to_owned(),
        revision: 0,
        ui,
    });
    Ok(json!({"session":session,"revision":0}))
}
fn scroll_session(current: &mut Live, id: &str, offset: f64) -> Result<Value, String> {
    let next = current
        .revision
        .checked_add(1)
        .ok_or("NATIVE_UI_REVISION_EXHAUSTED")?;
    let changed = current
        .ui
        .scroll_y(id, offset)
        .map_err(|e| format!("NATIVE_UI_SCROLL: {e:?}"))?;
    if changed {
        current.revision = next;
    }
    Ok(json!({"revision":current.revision,"changed":changed}))
}

fn wheel_session(
    current: &mut Live,
    point: [f64; 2],
    delta: f64,
    unit: u8,
) -> Result<Value, String> {
    let next = current
        .revision
        .checked_add(1)
        .ok_or("NATIVE_UI_REVISION_EXHAUSTED")?;
    let (consumed, changed) = current
        .ui
        .wheel(point, delta, unit)
        .map_err(|e| format!("NATIVE_UI_WHEEL: {e:?}"))?;
    if changed {
        current.revision = next;
    }
    Ok(
        json!({"revision":current.revision,"consumed":consumed,"changed":changed,"focus":current.ui.focused(),"nodes":if changed {Some(current.ui.nodes())} else {None}}),
    )
}
fn patch_session<'a>(
    current: &mut Live,
    patches: impl IntoIterator<Item = (&'a str, StatePatch)>,
    document: bool,
) -> Result<Value, String> {
    let next = current
        .revision
        .checked_add(1)
        .ok_or("NATIVE_UI_REVISION_EXHAUSTED")?;
    let result = if document {
        current.ui.patch_document_states(patches)
    } else {
        current.ui.patch_states(patches)
    }
    .map_err(|e| format!("NATIVE_UI_PATCH: {e:?}"))?;
    if result.visited > 0 {
        current.revision = next;
    }
    // Return only committed changed nodes; observation is bounded and uses the
    // session's stable-ID index. No full snapshot or second command can race.
    let mut nodes = Vec::with_capacity(result.changed_ids.len());
    for ids in result.changed_ids.chunks(256) {
        nodes.extend(
            current
                .ui
                .observe(ids)
                .expect("patch returns live unique IDs"),
        );
    }
    Ok(
        json!({"revision":current.revision,"changed":result.changed_ids,"visited":result.visited,"controls":result.control_updates,"nodes":nodes,"focus":current.ui.focused()}),
    )
}
fn input_session(current: &mut Live, event: Event) -> Result<Value, String> {
    let next = current
        .revision
        .checked_add(1)
        .ok_or("NATIVE_UI_REVISION_EXHAUSTED")?;
    let (routed, changed) = current
        .ui
        .route_visible(event.into())
        .map_err(|e| format!("NATIVE_UI_FOCUS_LAYOUT: {e:?}"))?;
    if changed {
        current.revision = next;
    }
    let mut reply =
        json!({"revision":current.revision,"routed":routed,"focus":current.ui.focused()});
    if changed {
        reply["nodes"] = json!(current.ui.nodes());
    }
    Ok(reply)
}
fn dispatch(
    state: &mut Option<Live>,
    used_ids: &mut BTreeSet<String>,
    request: Request,
) -> Result<Value, String> {
    if request.protocol != "native-ui-session/1" {
        return Err("NATIVE_UI_PROTOCOL".into());
    }
    let document_patch = matches!(&request.command, Command::PatchDocument { .. });
    match request.command {
        Command::Open {
            session,
            document,
            viewport: size,
        } => open_session(state, used_ids, &session, &document, size),
        Command::Snapshot { session, revision } => {
            let current = live(state, &session, revision)?;
            Ok(
                json!({"revision":current.revision,"nodes":current.ui.nodes(),"focus":current.ui.focused(),"work":current.ui.work()}),
            )
        }
        Command::Input {
            session,
            revision,
            event,
        } => input_session(live(state, &session, revision)?, event),
        Command::Observe {
            session,
            revision,
            ids,
        } => {
            let current = live(state, &session, revision)?;
            let nodes = current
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
            let current = live(state, &session, revision)?;
            let next = revision
                .checked_add(1)
                .ok_or("NATIVE_UI_REVISION_EXHAUSTED")?;
            let changed = current
                .ui
                .resize(viewport(size)?)
                .map_err(|e| format!("NATIVE_UI_LAYOUT: {e:?}"))?;
            if changed {
                current.revision = next;
            }
            Ok(json!({"revision":current.revision,"changed":changed}))
        }
        Command::Scroll {
            session,
            revision,
            id,
            offset,
        } => scroll_session(live(state, &session, revision)?, &id, offset),
        Command::Wheel {
            session,
            revision,
            point,
            delta,
            unit,
        } => wheel_session(live(state, &session, revision)?, point, delta, unit),
        Command::Patch {
            session,
            revision,
            id,
            text,
            visible,
            enabled,
        } => patch_session(
            live(state, &session, revision)?,
            std::iter::once((
                &*id,
                StatePatch {
                    text,
                    visible,
                    enabled,
                },
            )),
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
        } => patch_session(
            live(state, &session, revision)?,
            patches.iter_mut().map(PatchEntry::take),
            document_patch,
        ),
        Command::Close { session, revision } => {
            live(state, &session, revision)?;
            *state = None;
            Ok(json!({"closed":true}))
        }
    }
}
fn main() -> io::Result<()> {
    let stdin = io::stdin();
    let mut input = stdin.lock();
    let stdout = io::stdout();
    let mut output = stdout.lock();
    let mut state = None;
    let mut used_ids = BTreeSet::new();
    loop {
        let mut bytes = Vec::new();
        // Never allocate an unbounded line. An oversized frame terminates the
        // connection after a structured error, so no truncated suffix is parsed.
        let count = (&mut input).take(LIMIT + 1).read_until(b'\n', &mut bytes)?;
        if count == 0 {
            break;
        }
        if count as u64 > LIMIT {
            writeln!(
                output,
                "{}",
                json!({"ok":false,"error":"NATIVE_UI_REQUEST_TOO_LARGE"})
            )?;
            output.flush()?;
            break;
        }
        let result = serde_json::from_slice::<Request>(&bytes)
            .map_err(|_| "NATIVE_UI_REQUEST".into())
            .and_then(|r| dispatch(&mut state, &mut used_ids, r));
        let response = match result {
            Ok(value) => json!({"ok":true,"value":value}),
            Err(error) => json!({"ok":false,"error":error}),
        };
        writeln!(output, "{response}")?;
        output.flush()?;
    }
    Ok(())
}
