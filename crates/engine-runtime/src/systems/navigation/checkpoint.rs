use super::*;

#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct NavigationCheckpoint {
    version: String,
    world: String,
    snapshots: BTreeMap<String, Snapshot>,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Snapshot {
    destination_version: u64,
    mesh_revision: u64,
    status: String,
    error: Option<String>,
    iterations: usize,
    following: nav::FollowState,
    #[serde(default, skip_serializing_if = "Option::is_none", deserialize_with="avoidance_work")]
    avoidance: Option<nav::AvoidanceWork>,
}
fn avoidance_work<'de,D:serde::Deserializer<'de>>(d:D)->Result<Option<nav::AvoidanceWork>,D::Error>{nav::AvoidanceWork::deserialize(d).map(Some)}
fn invalid() -> ExecutionError {
    failure(
        "SDK_NAVIGATION_SAVE_INVALID",
        "Navigation state and committed observations differ",
    )
}
pub(crate) struct NavigationDefinition {
    pub(crate) agents:BTreeMap<String,NavigationAgent>,
    pub(crate) obstacle_writers:BTreeSet<String>,
    pub(crate) source_id:String,
    pub(crate) source_geometry:Option<nav::Geometry>,
    pub(crate) source_regions:Option<nav::RegionSource>,
    pub(crate) selected:bool,
    pub(crate) source_map2d:Option<nav::Map2d>,
    pub(crate) source_avoidance:Option<nav::AvoidanceConfig>,
    pub(crate) source_config:nav::Config,
}
impl NavigationSystem {
    #[cfg(test)]
    fn restore_full(&self,saved:&NavigationCheckpoint,physics:&PhysicsSystem)->Result<Self,ExecutionError>{self.definition.restore_full(saved,physics)}
}
impl NavigationSystem {
    pub(crate) fn capture_full(
        &self,
    ) -> Result<NavigationCheckpoint, ExecutionError> {
        if !self.pending.is_empty() || !self.pending_obstacles.is_empty() || self.pending_regions.is_some() {
            return Err(failure(
                "SDK_NAVIGATION_SAVE_PENDING",
                "Cannot save uncommitted navigation intents",
            ));
        }
        Ok(NavigationCheckpoint {
            version: if self.world.has_region_graph(){"native-navigation-driver-save/3"}else if self.definition.selected{"native-navigation-driver-save/2"}else{"native-navigation-driver-save/1"}.into(),
            world: String::from_utf8((if self.definition.selected{self.world.save_selected()}else{self.world.save()}).map_err(backend)?).map_err(|_| invalid())?,
            snapshots: self
                .snapshots
                .iter()
                .map(|(id, value)| {
                    serde_json::from_value(value.clone())
                        .map(|value| (id.clone(), value))
                        .map_err(|_| invalid())
                })
                .collect::<Result<_, _>>()?,
        })
    }
}
impl NavigationDefinition {
    fn regional_graph(&self)->bool{self.source_regions.as_ref().is_some_and(|r|r.version=="native-navigation-regions/2")}
    pub(crate) fn declaration_bytes(&self)->Result<usize,ExecutionError>{
        if self.selected{return super::super::restore_source::work::encoded(&(&self.agents,&self.obstacle_writers,&self.source_id,&self.source_geometry,&self.source_regions,&self.source_config,&self.source_map2d,&self.source_avoidance));}
        super::super::restore_source::work::encoded(&(&self.agents,&self.obstacle_writers,&self.source_id,&self.source_geometry,&self.source_regions,&self.source_config))
    }

    pub(crate) fn restore_full(
        self:&Rc<Self>,
        saved: &NavigationCheckpoint,
        physics: &PhysicsSystem,
    ) -> Result<NavigationSystem, ExecutionError> {
        if saved.version != if self.regional_graph(){"native-navigation-driver-save/3"}else if self.selected{"native-navigation-driver-save/2"}else{"native-navigation-driver-save/1"}
            || saved.world.len() > 524_288
            || saved.snapshots.len() > nav::MAX_AGENTS
        {
            return Err(invalid());
        }
        let world = if self.regional_graph(){
            nav::World::restore_region_graph(&self.source_id,self.source_regions.clone().ok_or_else(invalid)?,self.source_config,self.agents.keys().cloned().collect(),saved.world.as_bytes())
        } else if self.selected {
            nav::World::restore_selected(&self.source_id,self.source_geometry.as_ref(),self.source_regions.clone(),self.source_map2d.clone(),self.source_config,self.agents.keys().cloned().collect(),self.source_avoidance,saved.world.as_bytes())
        } else if let Some(regions) = &self.source_regions {
            nav::World::restore_regions(&self.source_id, regions.clone(), self.source_config,
                self.agents.keys().cloned().collect(), saved.world.as_bytes())
        } else {
            nav::World::restore(&self.source_id, self.source_geometry.as_ref().ok_or_else(invalid)?,
                self.source_config, self.agents.keys().cloned().collect(), saved.world.as_bytes())
        }.map_err(backend)?;
        if world.is_2d()!=matches!(physics,PhysicsSystem::Two(_)){return Err(invalid());}
        if world
            .checkpoint_follow_ticks()
            .any(|(_, tick)| tick >= physics.nav_tick())
        {
            return Err(invalid());
        }
        let mut tokens = BTreeMap::new();
        let mut seen = BTreeSet::new();
        for (token, state, iterations) in world.checkpoint_requests() {
            let snapshot = saved.snapshots.get(&token.agent).ok_or_else(invalid)?;
            let (status, error, valid_follow) = match state {
                nav::State::Queued => (
                    "queued",
                    None,
                    snapshot.following == nav::FollowState::Waiting,
                ),
                nav::State::Searching => (
                    "searching",
                    None,
                    snapshot.following == nav::FollowState::Waiting,
                ),
                nav::State::Ready { .. } => (
                    "ready",
                    None,
                    matches!(
                        snapshot.following,
                        nav::FollowState::Moving | nav::FollowState::Arrived
                    ),
                ),
                nav::State::Unreachable => (
                    "unreachable",
                    None,
                    snapshot.following == nav::FollowState::Stopped,
                ),
                nav::State::Outside => (
                    "outside",
                    None,
                    snapshot.following == nav::FollowState::Stopped,
                ),
                nav::State::Cancelled => (
                    "cancelled",
                    None,
                    snapshot.following == nav::FollowState::Stopped,
                ),
                nav::State::Invalidated => (
                    "invalidated",
                    None,
                    snapshot.following == nav::FollowState::Stopped,
                ),
                nav::State::Failed { code } => (
                    "failed",
                    Some(code.as_str()),
                    snapshot.following == nav::FollowState::Stopped,
                ),
            };
            if snapshot.destination_version != token.version
                || snapshot.mesh_revision != token.mesh_revision
                || snapshot.iterations != iterations
                || snapshot.status != status
                || snapshot.error.as_deref() != error
                || !valid_follow
            {
                return Err(invalid());
            }
            if let Some(w)=snapshot.avoidance {
                let Some(c)=self.source_avoidance else{return Err(invalid());};
                if w.neighbors>c.neighbors||!matches!(w.candidates,0|34)||(w.blocked&&w.candidates!=34)||(w.map_limited&&w.candidates!=34)||(!matches!(state,nav::State::Ready{..}))||
                    (w.saturated&&(w.candidates!=0||w.neighbors!=c.neighbors||w.map_limited||w.blocked)){return Err(invalid());}
            } else if self.source_avoidance.is_some() && matches!(state,nav::State::Ready{..}) {return Err(invalid());}
            seen.insert(token.agent.clone());
            if !matches!(state, nav::State::Cancelled) {
                let agent = self.agents.get(&token.agent).ok_or_else(invalid)?;
                if !physics.nav_present(&agent.body) {
                    return Err(invalid());
                }
                physics.nav_validate(&agent.body,[0.;3])?;
                tokens.insert(token.agent.clone(), token.clone());
            }
        }
        if seen != saved.snapshots.keys().cloned().collect() {
            return Err(invalid());
        }
        Ok(NavigationSystem {
            definition:self.clone(),
            world,
            pending: BTreeMap::new(),
            snapshots: saved
                .snapshots
                .iter()
                .map(|(id, value)| {
                    (
                        id.clone(),
                        serde_json::to_value(value).expect("admitted snapshot"),
                    )
                })
                .collect(),
            pending_obstacles: Vec::new(),
            pending_regions: None,
            tokens,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn navigation_save_rejects_pending_commands_and_obstacle_updates() {
        let geometry = nav::Geometry {
            vertices: vec![[-4., 0., -4.], [4., 0., -4.], [-4., 0., 4.], [4., 0., 4.]],
            triangles: vec![[0, 2, 1], [1, 2, 3]],
            areas: vec![],
        };
        let config = nav::Config::default();
        let definition=Rc::new(NavigationDefinition{agents:BTreeMap::new(),obstacle_writers:BTreeSet::new(),source_id:"navigation:test".into(),source_geometry:Some(geometry.clone()),source_regions:None,source_config:config,selected:false,source_map2d:None,source_avoidance:None});
        let mut driver = NavigationSystem {
            world: nav::World::new("navigation:test".into(), &geometry, config, vec![]).unwrap(),
            definition,pending:BTreeMap::new(),snapshots:BTreeMap::new(),pending_obstacles:Vec::new(),pending_regions:None,tokens:BTreeMap::new(),
        };
        assert!(driver.capture_full().is_ok());
        driver.pending.insert("agent:pending".into(), None);
        assert_eq!(
            driver.capture_full().err().unwrap().code,
            "SDK_NAVIGATION_SAVE_PENDING"
        );
        driver.pending.clear();
        driver.pending_obstacles.push(nav::ObstacleChange::Remove {
            id: "obstacle:pending".into(),
        });
        assert_eq!(
            driver.capture_full().err().unwrap().code,
            "SDK_NAVIGATION_SAVE_PENDING"
        );
    }
}
