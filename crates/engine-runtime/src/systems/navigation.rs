use super::physics::{CharacterCommand, PhysicsSystem};
use super::*;
use ai_game_navigation as nav;
use ai_game_physics::{CharacterSettings, MAX_COMMANDS};
use sha2::{Digest, Sha256};
pub(crate) mod checkpoint;
mod physics_port;
pub(crate) use checkpoint::NavigationCheckpoint;

#[derive(Debug, Deserialize, Serialize)]
#[serde(try_from="serde_json::Value")]
pub struct NavigationSource {
    pub version: String,
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dimension: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub map2d: Option<nav::Map2d>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub avoidance: Option<nav::AvoidanceConfig>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub geometry: Option<nav::Geometry>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub regions: Option<nav::RegionSource>,
    pub config: nav::Config,
    pub agents: Vec<NavigationAgent>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub obstacle_writers: Vec<String>,
}
#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct NavigationAgent {
    pub id: String,
    pub body: String,
    pub anchor_offset: Vec<f32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub layers: Option<u16>,
    pub speed: f32,
    pub arrival_distance: f32,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct NavigationSourceWire {
    version: String,
    id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    dimension: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    map2d: Option<nav::Map2d>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    avoidance: Option<nav::AvoidanceConfig>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    geometry: Option<nav::Geometry>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    regions: Option<nav::RegionSource>,
    config: nav::Config,
    agents: Vec<NavigationAgent>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    obstacle_writers: Vec<String>,
}
impl TryFrom<serde_json::Value> for NavigationSource {
    type Error=String;
    fn try_from(value:serde_json::Value)->Result<Self,String>{
        let selected=value.get("version").and_then(|v|v.as_str())==Some("native-navigation/3");
        if !selected && (["dimension","map2d","avoidance"].iter().any(|k|value.get(k).is_some())||value.get("agents").and_then(|v|v.as_array()).is_some_and(|agents|agents.iter().any(|a|a.get("layers").is_some()))){return Err("New navigation fields require source/3".into());}
        if selected && (["dimension","map2d","avoidance"].iter().any(|k|value.get(k).is_some_and(|v|v.is_null()))||value.get("agents").and_then(|v|v.as_array()).is_some_and(|agents|agents.iter().any(|a|a.get("layers").is_some_and(|v|v.is_null())))){return Err("Null navigation selection is unsupported".into());}
        let w:NavigationSourceWire=serde_json::from_value(value).map_err(|e|e.to_string())?;
        Ok(Self{version:w.version,id:w.id,dimension:w.dimension,map2d:w.map2d,avoidance:w.avoidance,geometry:w.geometry,regions:w.regions,config:w.config,agents:w.agents,obstacle_writers:w.obstacle_writers})
    }
}
impl NavigationAgent {
    fn offset(&self)->[f32;3]{if self.anchor_offset.len()==2{[self.anchor_offset[0],0.,self.anchor_offset[1]]}else{[self.anchor_offset[0],self.anchor_offset[1],self.anchor_offset[2]]}}
    fn filter(&self)->nav::Filter{nav::Filter{include:self.layers.unwrap_or(0x7fff),exclude:0}}
}
pub(crate) struct NavigationSystem {
    pub(crate) definition:Rc<checkpoint::NavigationDefinition>,
    pub world: nav::World,
    pub pending: BTreeMap<String, Option<[f32; 3]>>,
    pub snapshots: BTreeMap<String, serde_json::Value>,
    pub pending_obstacles: Vec<nav::ObstacleChange>,
    pub(crate) pending_regions: Option<super::navigation_regions::RegionRequest>,
    tokens: BTreeMap<String, nav::Token>,
}
fn backend(error: nav::Error) -> ExecutionError {
    failure(error.code, error.code)
}
impl<V: ComponentValidator + 'static> NativeExecution<V> {
    pub fn install_navigation(&mut self, source: NavigationSource) -> Result<(), ExecutionError> {
        if self.tick() != 0
            || self.failed
            || self.cancellation.is_cancelled()
            || self.systems.navigation.is_some()
            || !matches!(source.version.as_str(), "native-navigation/1" | "native-navigation/2" | "native-navigation/3" | "native-navigation/4")
            || source.agents.len() > nav::MAX_AGENTS
        {
            return Err(failure(
                "SDK_NAVIGATION_SOURCE_INVALID",
                "Requires cold declared navigation source",
            ));
        }
        let regional=source.version=="native-navigation/4";
        let selected=source.version=="native-navigation/3";
        let planar=source.dimension.as_deref()==Some("2d");
        if !selected && (source.dimension.is_some()||source.map2d.is_some()||source.avoidance.is_some()||source.agents.iter().any(|a|a.layers.is_some())){return Err(failure("SDK_NAVIGATION_SOURCE_INVALID","New fields require navigation/3"));}
        match source.version.as_str() {
            "native-navigation/1" if source.geometry.is_some() && source.regions.is_none() => {},
            "native-navigation/2" if source.geometry.is_none() && source.regions.is_some() && source.obstacle_writers.is_empty() && self.systems.terrain.is_empty() => {},
            "native-navigation/4" if source.geometry.is_none() && source.regions.is_some() && source.obstacle_writers.is_empty() && self.systems.terrain.is_empty() && !source.agents.is_empty()=>{},
            "native-navigation/3" if self.systems.terrain.is_empty() &&
                ((planar && source.map2d.is_some() && source.geometry.is_none() && source.regions.is_none()) ||
                (source.dimension.as_deref()==Some("3d") && source.map2d.is_none() && (source.geometry.is_some() != source.regions.is_some()) && (source.regions.is_none()||source.obstacle_writers.is_empty()))) => {},
            _ => return Err(failure("SDK_NAVIGATION_SOURCE_INVALID","Select one supported dimension and geometry owner; regions are static and source/3 does not select deformable terrain")),
        }
        let writers: BTreeSet<_> = source.obstacle_writers.iter().cloned().collect();
        if writers.len() > 128
            || writers.len() != source.obstacle_writers.len()
            || writers
                .iter()
                .any(|id| !self.control.definitions.iter().any(|system| &system.id == id))
        {
            return Err(failure(
                "SDK_NAVIGATION_WRITERS_INVALID",
                "Expected unique installed system IDs",
            ));
        }
        let physics = self.systems
            .physics
            .as_ref()
            .ok_or_else(|| failure("SDK_NAVIGATION_PHYSICS_REQUIRED", "3D physics required"))?;
        let physics = physics.borrow();
        if planar != matches!(&*physics,PhysicsSystem::Two(_)){return Err(failure("SDK_NAVIGATION_PHYSICS_REQUIRED","Navigation and Physics dimensions must agree"));}
        let mut bodies = BTreeSet::new();
        for agent in &source.agents {
            if !bodies.insert(&agent.body)
                || !physics.nav_present(&agent.body)
                || agent.anchor_offset.len()!=if planar{2}else{3}
                || agent.layers.is_some_and(|l|l==0||l&0x8000!=0)
                || agent
                    .anchor_offset
                    .iter()
                    .any(|v| !v.is_finite() || v.abs() > 100.)
                || !agent.speed.is_finite()
                || !(0.01..=100.).contains(&agent.speed)
                || !agent.arrival_distance.is_finite()
                || !(0.001..=1.).contains(&agent.arrival_distance)
            {
                return Err(failure(
                    "SDK_NAVIGATION_AGENT_INVALID",
                    "Invalid or duplicate physical agent",
                ));
            }
            physics.nav_validate(&agent.body,[0.;3])?;
            physics.nav_planar_fits(&agent.body,source.config.radius)?;
        }
        if regional && !self.control.definitions.iter().any(|s|source.agents.iter().all(|a|physics.nav_authorized(&a.body,&s.writable,s.object_namespace.as_deref()))){return Err(failure("SDK_NAVIGATION_REGION_AUTHORITY","One System must control all declared agents"));}
        let ids=source.agents.iter().map(|a| a.id.clone()).collect();
        let (mut world,source_geometry) = if let Some(map)=&source.map2d {
            (nav::World::new_2d(source.id.clone(),map.clone(),source.config,ids).map_err(backend)?,None)
        } else if let Some(regions) = &source.regions {
            ((if regional{nav::World::new_region_graph(source.id.clone(), regions.clone(), source.config, ids)}else{nav::World::new_regions(source.id.clone(), regions.clone(), source.config, ids)}).map_err(backend)?, None)
        } else {
            let geometry = source.geometry.as_ref().expect("admitted single geometry");
            if self.systems.terrain.is_empty() {
                (nav::World::new(source.id.clone(), geometry, source.config, ids).map_err(backend)?,Some(geometry.clone()))
            } else {
                let (world, baseline) = nav::World::new_with_surface(source.id.clone(), geometry, source.config, ids,
                    |geometry|super::terrain::project_geometry(geometry,&self.systems.terrain)).map_err(backend)?;
                (world,Some(baseline))
            }
        };
        if let Some(config)=source.avoidance{world.select_avoidance(config).map_err(backend)?;}
        self.revision = format!(
            "{:x}",
            Sha256::digest(
                // Binds the height-quantized corner progression policy to saves/replay identity.
                serde_json::to_vec(&(if regional{"native-navigation-sdk/11-region-graph"}else if selected{"native-navigation-sdk/10-planar-avoidance"}else{"native-navigation-sdk/9-grounded-surface-corners"}, &self.revision, &source))
                    .map_err(|e| failure("SDK_REVISION_ERROR", e))?
            )
        );
        let definition=Rc::new(checkpoint::NavigationDefinition {source_id:source.id,source_geometry,
            source_regions:source.regions,source_map2d:source.map2d,source_avoidance:source.avoidance,selected,source_config:source.config,agents:source.agents.into_iter().map(|a|(a.id.clone(),a)).collect(),obstacle_writers:writers});
        self.systems.navigation = Some(Rc::new(RefCell::new(NavigationSystem {
            definition,world,pending:BTreeMap::new(),snapshots:BTreeMap::new(),tokens:BTreeMap::new(),pending_obstacles:Vec::new(),pending_regions:None,
        })));
        Ok(())
    }
    pub fn navigation_residency_work(&self) -> Option<nav::ResidencyWork> {
        self.systems.navigation.as_ref().and_then(|n| n.borrow().world.residency_work())
    }
    pub fn navigation_work(&self) -> Option<nav::Work> {
        self.systems.navigation.as_ref().map(|n| n.borrow().world.work())
    }

}
impl NavigationSystem {
    pub(crate) fn replace_surface_geometry(&mut self, geometry:nav::Geometry,physics:&super::physics::PhysicsSystem3,observed:&mut dyn FnMut(&'static str),project_target:impl Fn([f32;3])->[f32;3])->Result<(),ExecutionError> {
        let anchors=self.world.active_agents().into_iter().map(|id|{
            let a=&self.definition.agents[id];
            let p=physics.world.read(&a.body).map_err(|e|failure(e.code,e.code))?.position;
            Ok(nav::AgentAnchor {agent:id.into(),position:std::array::from_fn(|i|p[i]+a.offset()[i])})
        }).collect::<Result<Vec<_>,ExecutionError>>()?;
        let destinations=self.world.active_destinations().into_iter().map(|(agent,p)|nav::AgentAnchor{agent:agent.into(),position:project_target(p)}).collect::<Vec<_>>();
        for token in self.world.replace_geometry_replan_observed(&geometry,self.definition.source_config,&anchors,&destinations,observed).map_err(backend)? {
            self.tokens.insert(token.agent.clone(),token);
        }
        Ok(())
    }
    fn stop(&mut self, id: &str) -> Result<(), ExecutionError> {
        if let Some(token) = self.tokens.remove(id) {
            self.world.cancel(&token).map_err(backend)?;
            let (_, iterations) = self.world.request_state(&token).map_err(backend)?;
            self.snapshots.insert(id.to_owned(), serde_json::json!({
                "destinationVersion":token.version, "meshRevision":token.mesh_revision,
                "status":"cancelled", "error":null, "iterations":iterations, "following":"Stopped"
            }));
        }
        Ok(())
    }
    fn step(&mut self, physics: &mut PhysicsSystem) -> Result<(), ExecutionError> {
        for (id, target) in std::mem::take(&mut self.pending) {
            let agent = &self.definition.agents[&id];
            if let Some(target) = target {
                let position = physics.nav_position(&agent.body)?;
                let start = std::array::from_fn(|i| position[i] + agent.offset()[i]);
                let token = self
                    .world
                    .request(&id, start, target, agent.filter())
                    .map_err(backend)?;
                self.tokens.insert(id, token);
            } else {
                self.stop(&id)?;
            }
        }
        // Remove inactive bodies before collecting anchors or replanning.
        let mut removed_agents = Vec::new();
        for id in self.tokens.keys() {
            let body = &self.definition.agents[id].body;
            if !physics.nav_present(body) {
                removed_agents.push(id.clone());
            }
        }
        for id in removed_agents {
            self.stop(&id)?;
        }
        if let Some(request)=self.pending_regions.take(){
            let anchors=self.world.region_query_agents().into_iter().map(|id|{let a=&self.definition.agents[id];let p=physics.nav_position(&a.body)?;Ok(nav::AgentAnchor{agent:id.into(),position:std::array::from_fn(|i|p[i]+a.offset()[i])})}).collect::<Result<Vec<_>,ExecutionError>>()?;
            for token in self.world.update_regions(request.expected_revision,&request.changes,&anchors).map_err(backend)?.replanned {self.tokens.insert(token.agent.clone(),token);}
        }
        if !self.pending_obstacles.is_empty() {
            let anchors = self
                .world
                .active_agents()
                .into_iter()
                .map(|id| {
                    let agent = &self.definition.agents[id];
                    let position = physics.nav_position(&agent.body)?;
                    Ok(nav::AgentAnchor {
                        agent: id.to_owned(),
                        position: std::array::from_fn(|i| position[i] + agent.offset()[i]),
                    })
                })
                .collect::<Result<Vec<_>, ExecutionError>>()?;
            let revision = self.world.revision();
            let update = self
                .world
                .update_obstacles(revision, &self.pending_obstacles, &anchors)
                .map_err(backend)?;
            self.pending_obstacles.clear();
            for token in update.replanned {
                self.tokens.insert(token.agent.clone(), token);
            }
        }
        self.world.advance(nav::MAX_ADVANCE).map_err(backend)?;
        let mut follows=BTreeMap::new();
        for (id, token) in &self.tokens {
            let agent = &self.definition.agents[id];
            let removed = !physics.nav_present(&agent.body);
            let follow = if removed {
                self.world.cancel(token).map_err(backend)?;
                nav::Follow {
                    state: nav::FollowState::Stopped,
                    translation: [0.; 3],
                }
            } else {
                let position = physics.nav_position(&agent.body)?;
                self.world
                    .follow_step(
                        token,
                        std::array::from_fn(|i| position[i] + agent.offset()[i]),
                        nav::FollowSettings {
                            speed: agent.speed,
                            arrival_distance: agent.arrival_distance,
                        },
                        physics.nav_tick(),
                    )
                    .map_err(backend)?
            };
            follows.insert(id.clone(),follow);
        }
        let batch=if self.world.avoidance_config().is_some(){
            let mut samples=Vec::with_capacity(self.definition.agents.len());
            for (id,a) in &self.definition.agents {
                if !physics.nav_present(&a.body){continue;}
                let p=physics.nav_position(&a.body)?;let offset=a.offset();let p=std::array::from_fn::<_,3,_>(|i|p[i]+offset[i]);
                let active=self.tokens.get(id).filter(|t|matches!(self.world.request_state(t),Ok((nav::State::Ready{..},_))));
                let translation=follows.get(id).map(|f|f.translation).unwrap_or([0.;3]);
                samples.push(nav::AvoidanceAgent{id:id.clone(),token:active.cloned(),position:[p[0],p[2]],elevation:p[1],preferred:[translation[0]*60.,translation[2]*60.],max_speed:a.speed,layers:a.filter().include});
            }
            Some(self.world.avoid(physics.nav_tick(),samples).map_err(backend)?)
        }else{None};
        for (id,token) in &self.tokens {
            let agent=&self.definition.agents[id];let mut follow=follows.remove(id).expect("collected");
            let mut work=None;
            if let Some(batch)=&batch {
                if matches!(self.world.request_state(token),Ok((nav::State::Ready{..},_))){
                    let (v,w)=self.world.avoidance_motion(batch,physics.nav_tick(),token).map_err(backend)?;
                    follow.translation=[v[0]/60.,0.,v[1]/60.];work=Some(w);
                }
            }
            if follow.translation != [0.;3] {
                // Physics alone resolves support and collisions, under the shared command budget.
                follow.translation[1]=if self.world.is_2d(){0.}else{-0.001};
                physics.nav_queue(&agent.body,follow.translation)?;
            }
            let (state, iterations) = self.world.request_state(token).map_err(backend)?;
            let (status, error) = match state {
                nav::State::Queued => ("queued", None),
                nav::State::Searching => ("searching", None),
                nav::State::Ready { .. } => ("ready", None),
                nav::State::Unreachable => ("unreachable", None),
                nav::State::Outside => ("outside", None),
                nav::State::Cancelled => ("cancelled", None),
                nav::State::Invalidated => ("invalidated", None),
                nav::State::Failed { code } => ("failed", Some(code)),
            };
            self.snapshots.insert(id.clone(), serde_json::json!({"destinationVersion": token.version, "meshRevision": token.mesh_revision, "status": status, "error": error, "iterations": iterations, "following": follow.state}));
            if let Some(work)=work {self.snapshots.get_mut(id).expect("inserted")["avoidance"]=serde_json::to_value(work).expect("bounded work");}
        }
        Ok(())
    }
}

impl super::SimulationSystems {
    pub(crate) fn step_navigation(&mut self) -> Result<(), ExecutionError> {
        let Some(navigation) = &self.navigation else {
            return Ok(());
        };
        let mut navigation = navigation.borrow_mut();
        let physics = self.physics.as_ref().expect("admitted physics");
        let mut physics = physics.borrow_mut();
        navigation.step(&mut physics)
    }
}
