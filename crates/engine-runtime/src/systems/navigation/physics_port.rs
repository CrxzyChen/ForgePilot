//! World bindings and command admission belong to Systems, not Navigation Server.
use super::*;
macro_rules! dispatch {
    ($value:expr,$p:ident,$body:expr) => {
        match $value {
            PhysicsSystem::Two($p) => $body,
            PhysicsSystem::Three($p) => $body,
        }
    };
}
impl PhysicsSystem {
    pub(crate) fn nav_authorized(&self,id:&str,writable:&BTreeSet<ComponentKey>,namespace:Option<&str>)->bool{
        dispatch!(self,p,p.bindings.get(id).is_some_and(|key|p.may_control(id,key,writable,namespace)))
    }
    pub(super) fn nav_planar_fits(&self, id: &str, radius: f32) -> Result<(), ExecutionError> {
        if let Self::Two(p) = self {
            if p.world
                .planar_body_radius(id)
                .map_err(|e| failure(e.code, e.code))?
                > radius
            {
                return Err(failure(
                    "SDK_NAVIGATION_AGENT_INVALID",
                    "Physical circle exceeds navigation clearance",
                ));
            }
        }
        Ok(())
    }
    pub(super) fn nav_tick(&self) -> u64 {
        dispatch!(self, p, p.world.tick())
    }
    pub(super) fn nav_present(&self, id: &str) -> bool {
        dispatch!(
            self,
            p,
            p.bindings.contains_key(id)
                && !p.pending_removals.contains(id)
                && !p.residency.as_ref().is_some_and(|r| r.parked.contains(id))
        )
    }
    pub(super) fn nav_position(&self, id: &str) -> Result<[f32; 3], ExecutionError> {
        match self {
            Self::Two(p) => p.world.read(id).map(|b| nav::map2d::embed(b.position)),
            Self::Three(p) => p.world.read(id).map(|b| b.position),
        }
        .map_err(|e| failure(e.code, e.code))
    }
    pub(super) fn nav_validate(
        &self,
        id: &str,
        translation: [f32; 3],
    ) -> Result<(), ExecutionError> {
        match self {
            Self::Two(p) => p
                .world
                .validate_planar_motion(id, nav::map2d::project(translation)),
            Self::Three(p) => p.world.validate_character_body_motion(
                id,
                translation,
                CharacterSettings::default(),
            ),
        }
        .map_err(|e| failure(e.code, e.code))
    }
    pub(super) fn nav_queue(
        &mut self,
        id: &str,
        translation: [f32; 3],
    ) -> Result<(), ExecutionError> {
        dispatch!(self, p, {
            if p.pending_motion_ids.contains(id) || p.pending_character_ids.contains(id) {
                return Err(failure(
                    "SDK_PHYSICS_COMMAND_CONFLICT",
                    "Navigation conflicts with explicit motion",
                ));
            }
            if p.pending.len()
                + p.pending_characters.len()
                + p.pending_removals.len()
                + p.pending_births.len()
                >= MAX_COMMANDS
            {
                return Err(failure(
                    "SDK_PHYSICS_COMMAND_LIMIT",
                    "Navigation shares physical command budget",
                ));
            }
        });
        self.nav_validate(id, translation)?;
        dispatch!(self, p, {
            p.pending_character_ids.insert(id.into());
            p.pending_characters.push(CharacterCommand {
                body: id.into(),
                translation,
                settings: CharacterSettings::default(),
            });
            p.commands_queued += 1;
        });
        Ok(())
    }
}
