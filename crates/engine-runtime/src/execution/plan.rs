//! Cold-compiled engine stages for the installed SDK contract. This is not a
//! task scheduler: one transaction consumes the plan in deterministic order.
use ai_game_core::execution::{ExecutionError, execution_failure as failure};

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) enum Phase {
    Input,
    Control,
    Audio,
    Animation,
    Terrain,
    Navigation,
    Physics,
    Validation,
    Commit,
}
use Phase::*;
const PHASES: [Phase; 9] = [
    Input, Control, Audio, Animation, Terrain, Navigation, Physics, Validation, Commit,
];
const WORLD: u16 = 1;
const LOGIC: u16 = 2;
const COMMANDS: u16 = 4;
const BACKENDS: u16 = 8;
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Access {
    reads: u16,
    writes: u16,
}
impl Phase {
    fn access(self) -> Access {
        match self {
            Input => Access {
                reads: LOGIC,
                writes: LOGIC,
            },
            Control => Access {
                reads: WORLD | LOGIC | BACKENDS,
                writes: WORLD | LOGIC | COMMANDS,
            },
            Audio | Animation => Access {
                reads: WORLD | COMMANDS | BACKENDS,
                writes: WORLD | LOGIC | COMMANDS,
            },
            Terrain => Access { reads: WORLD | BACKENDS, writes: BACKENDS },
            Navigation => Access {
                reads: COMMANDS | BACKENDS,
                writes: COMMANDS | BACKENDS,
            },
            Physics => Access {
                reads: WORLD | COMMANDS | BACKENDS,
                writes: WORLD | LOGIC | BACKENDS,
            },
            Validation => Access {
                reads: WORLD | BACKENDS,
                writes: 0,
            },
            Commit => Access {
                reads: WORLD | LOGIC,
                writes: WORLD | LOGIC,
            },
        }
    }
    pub(crate) fn origin(self) -> &'static str {
        match self {
            Input => "engine:input",
            Control => "engine:control",
            Audio => "engine:audio",
            Animation => "engine:animation",
            Terrain => "engine:terrain",
            Navigation => "engine:navigation",
            Physics => "engine:physics",
            Validation => "engine:audio-validation",
            Commit => "engine:commit",
        }
    }
    pub(crate) fn label(self) -> &'static str {
        match self {
            Input => "input",
            Control => "control",
            Audio => "audio",
            Animation => "animation",
            Terrain => "terrain",
            Navigation => "navigation",
            Physics => "physics",
            Validation => "audio validation",
            Commit => "commit",
        }
    }
}

struct Declaration {
    phase: Phase,
    after: Vec<Phase>,
    access: Access,
}
#[derive(Debug)]
pub(crate) struct Plan {
    order: [Phase; 9],
}
impl Plan {
    pub(crate) fn installed() -> Result<Self, ExecutionError> {
        Self::compile(Self::declarations())
    }
    fn declarations() -> Vec<Declaration> {
        PHASES
            .iter()
            .enumerate()
            .map(|(i, &phase)| Declaration {
                phase,
                after: if i == 0 { vec![] } else { vec![PHASES[i - 1]] },
                access: phase.access(),
            })
            .collect()
    }
    fn compile(rows: Vec<Declaration>) -> Result<Self, ExecutionError> {
        let invalid = || {
            failure(
                "SDK_STAGE_PLAN_INVALID",
                "Duplicate, missing or unauthorized stage declaration",
            )
        };
        if rows.len() != PHASES.len() {
            return Err(invalid());
        }
        for (i, phase) in PHASES.iter().enumerate() {
            let found: Vec<_> = rows.iter().filter(|r| r.phase == *phase).collect();
            if found.len() != 1
                || found[0].access != phase.access()
                || (i > 0 && !found[0].after.contains(&PHASES[i - 1]))
                || found[0].after.iter().any(|p| *p == *phase)
            {
                return Err(invalid());
            }
        }
        let mut order = [Input; 9];
        for i in 0..order.len() {
            let row = rows
                .iter()
                .find(|r| {
                    !order[..i].contains(&r.phase) && r.after.iter().all(|p| order[..i].contains(p))
                })
                .ok_or_else(|| {
                    failure(
                        "SDK_STAGE_DEPENDENCY_CYCLE",
                        "Cyclic engine stage dependencies",
                    )
                })?;
            order[i] = row.phase;
        }
        Ok(Self { order })
    }
    pub(crate) fn cursor(&self) -> Cursor<'_> {
        Cursor {
            plan: self,
            next: 0,
        }
    }
}
pub(crate) struct Cursor<'a> {
    plan: &'a Plan,
    next: usize,
}
pub(crate) struct Permit {
    phase: Phase,
    access: Access,
}
impl Cursor<'_> {
    pub(crate) fn enter(&mut self, phase: Phase) -> Result<Permit, ExecutionError> {
        if self.plan.order.get(self.next) != Some(&phase) {
            return Err(failure(
                "SDK_STAGE_ORDER",
                format!("Unexpected stage {phase:?}"),
            ));
        }
        self.next += 1;
        Ok(Permit {
            phase,
            access: phase.access(),
        })
    }
}
impl Permit {
    pub(crate) fn require(&self, phase: Phase) -> Result<(), ExecutionError> {
        if self.phase != phase || self.access != phase.access() {
            return Err(failure(
                "SDK_STAGE_ACCESS",
                "Stage capability does not grant this operation",
            ));
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn dependency_cycles_and_illegal_access_are_rejected_before_execution() {
        let mut rows = Plan::declarations();
        rows[1].after.push(Physics);
        assert_eq!(
            Plan::compile(rows).unwrap_err().code,
            "SDK_STAGE_DEPENDENCY_CYCLE"
        );
        let mut rows = Plan::declarations();
        rows[6].access.writes = WORLD;
        assert_eq!(
            Plan::compile(rows).unwrap_err().code,
            "SDK_STAGE_PLAN_INVALID"
        );
        let mut rows = Plan::declarations();
        rows[5].after.clear();
        assert_eq!(
            Plan::compile(rows).unwrap_err().code,
            "SDK_STAGE_PLAN_INVALID"
        );
        let plan = Plan::installed().unwrap();
        let mut cursor = plan.cursor();
        assert_eq!(cursor.enter(Physics).err().unwrap().code, "SDK_STAGE_ORDER");
        let input = cursor.enter(Input).unwrap();
        assert_eq!(input.require(Control).unwrap_err().code, "SDK_STAGE_ACCESS");
        for phase in &PHASES[1..] {
            cursor.enter(*phase).unwrap().require(*phase).unwrap();
        }
        assert_eq!(cursor.enter(Commit).err().unwrap().code, "SDK_STAGE_ORDER");
    }
}
