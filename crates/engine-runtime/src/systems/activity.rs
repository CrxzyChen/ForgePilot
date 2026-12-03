//! Authoritative committed-position activity. No camera, resource or solver ownership.
use super::*;
use crate::native_components::semantic_id;
use sha2::{Digest, Sha256};
mod residents;
pub use residents::DormantPrefabs;
use residents::Residency;

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct ActivitySource {
    pub version: String,
    pub focus: String,
    pub cells: Vec<ActivityCell>,
    pub systems: BTreeMap<String, Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none", deserialize_with = "present_residents")]
    pub residents: Option<BTreeMap<String, String>>,
}
fn present_residents<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Option<BTreeMap<String, String>>, D::Error> {
    BTreeMap::deserialize(d).map(Some)
}
#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct ActivityCell {
    pub id: String,
    pub min: [f64; 3],
    pub max: [f64; 3],
}
pub(crate) struct Activity {
    source: ActivitySource,
    position: Option<[f64; 3]>,
    allowed: BTreeSet<String>,
    residency: Option<Residency>,
}

pub(crate) fn validate_behavior_composition(
    activity: Option<&ActivitySource>,
    behaviors: Option<&crate::behavior::BehaviorSource>,
    uses_partitioned_save_or_physics_residency: bool,
) -> Result<(), ExecutionError> {
    let persistent_actors = activity.is_some_and(|source| matches!(source.version.as_str(),"native-activity/2"|"native-activity/3"));
    if persistent_actors && !behaviors.is_some_and(|source| source.dynamic()) {
        let detail = if activity.is_some_and(|a| a.version == "native-activity/3") {
            "Activity/3 requires dynamic prefab behaviors"
        } else {
            "Activity/2 requires dynamic prefab behaviors"
        };
        return Err(failure("SDK_ACTIVITY_SOURCE_INVALID", detail));
    }
    if let Some(behaviors) = behaviors.filter(|source| source.version != "native-object-behavior/1") {
        if uses_partitioned_save_or_physics_residency || (activity.is_some() && !persistent_actors) {
            return Err(failure("SDK_BEHAVIOR_COMBINATION_UNSUPPORTED",
                "Behavior/2 requires whole-World active lifetime tracking"));
        }
        if activity.is_some_and(|source| behaviors.systems().any(|id| source.systems.contains_key(id))) {
            return Err(failure("SDK_BEHAVIOR_COMBINATION_UNSUPPORTED",
                "Persistent actor template systems must remain globally active"));
        }
    }
    Ok(())
}

pub(crate) fn revision(
    source: Option<&ActivitySource>,
    prior: &str,
    authored_objects: &[String],
) -> Result<String, ExecutionError> {
    if source.and_then(|s|s.residents.as_ref()).is_some_and(|residents|authored_objects.iter().any(|id|residents.contains_key(id))) {
        return Err(failure("SDK_ACTIVITY_SOURCE_INVALID","Resident instance collides with a source object"));
    }
    source.map_or_else(
        || Ok(prior.into()),
        |s| {
            serde_json::to_vec(&(prior, s))
                .map(|v| format!("{:x}", Sha256::digest(v)))
                .map_err(|e| failure("SDK_REVISION_ERROR", e))
        },
    )
}

pub(crate) fn validate_archive(
    source: Option<&ActivitySource>,
    saved: Option<&DormantPrefabs>,
) -> Result<(), ExecutionError> {
    if source.is_some_and(|s|s.version=="native-activity/3") != saved.is_some() {
        return Err(failure("SDK_ACTIVITY_CHECKPOINT_INVALID", "Saved residency model differs from source"));
    }
    Ok(())
}
impl Activity {
    fn new(source: ActivitySource, systems: &[NativeSystem]) -> Result<Self, ExecutionError> {
        let ids: BTreeSet<_> = source.cells.iter().map(|c| c.id.as_str()).collect();
        if !matches!(source.version.as_str(), "native-activity/1" | "native-activity/2" | "native-activity/3")
            || (source.version == "native-activity/3") != source.residents.is_some()
            || !semantic_id(&source.focus)
            || source.cells.is_empty()
            || source.cells.len() > 256
            || ids.len() != source.cells.len()
            || source.systems.is_empty()
            || source.systems.len() > 256
            || source.cells.iter().any(|c| {
                !semantic_id(&c.id)
                    || (0..3).any(|i| {
                        !c.min[i].is_finite()
                            || !c.max[i].is_finite()
                            || c.min[i] >= c.max[i]
                            || c.min[i].abs() > 100000.
                            || c.max[i].abs() > 100000.
                    })
            })
            || source.systems.iter().any(|(s, c)| {
                !systems.iter().any(|v| &v.id == s)
                    || c.is_empty()
                    || c.len() > 32
                    || c.iter().collect::<BTreeSet<_>>().len() != c.len()
                    || c.iter().any(|id| !ids.contains(id.as_str()))
            })
        {
            return Err(failure(
                "SDK_ACTIVITY_SOURCE_INVALID",
                "Invalid version, bounds, focus or local system/cell references",
            ));
        }
        let residency = source.residents.as_ref().map(|homes| Residency::new(homes,&ids,&source.focus,systems)).transpose()?;
        Ok(Self {
            source,
            position: None,
            allowed: BTreeSet::new(),
            residency,
        })
    }
    pub(crate) fn allows(&self, id: &str) -> bool {
        !self.source.systems.contains_key(id) || self.allowed.contains(id)
    }
    fn refresh<V: ComponentValidator>(
        &mut self,
        world: &ResidentComponents<V>,
    ) -> Result<(), ExecutionError> {
        let rows = world
            .observe_objects(std::slice::from_ref(&self.source.focus))
            .map_err(|e| failure(e.code, e.detail))?;
        let p = rows
            .objects
            .into_iter()
            .next()
            .and_then(|r| r.presentation)
            .filter(|p| p.metadata.effective.enabled)
            .and_then(|p| p.matrix3d)
            .ok_or_else(|| {
                failure(
                    "SDK_ACTIVITY_FOCUS_UNAVAILABLE",
                    "Committed enabled 3D focus required",
                )
            })?;
        let position = [p[9], p[10], p[11]];
        if position.iter().any(|v| !v.is_finite() || v.abs() > 100000.) {
            return Err(failure(
                "SDK_ACTIVITY_FOCUS_UNAVAILABLE",
                "Focus outside supported coordinates",
            ));
        }
        if self.position == Some(position) {
            return Ok(());
        }
        let active: BTreeSet<_> = self
            .source
            .cells
            .iter()
            .filter(|c| (0..3).all(|i| position[i] >= c.min[i] && position[i] <= c.max[i]))
            .map(|c| c.id.as_str())
            .collect();
        self.allowed = self
            .source
            .systems
            .iter()
            .filter(|(_, cells)| cells.iter().any(|c| active.contains(c.as_str())))
            .map(|(s, _)| s.clone())
            .collect();
        if let Some(residency) = &mut self.residency {
            residency.refresh_cells(&active);
        }
        self.position = Some(position);
        Ok(())
    }
}
impl<V: ComponentValidator + 'static> NativeExecution<V> {
    pub(crate) fn install_activity(
        &mut self,
        source: Rc<ActivitySource>,
    ) -> Result<(), ExecutionError> {
        if self.failed || self.cancellation.is_cancelled() || self.systems.activity.is_some() {
            return Err(failure(
                "SDK_ACTIVITY_LIFECYCLE_INVALID",
                "Requires a live source assembly",
            ));
        }
        let definition=source.clone();
        let mut activity = Activity::new((*source).clone(), &self.control.definitions)?;
        activity.refresh(&self.world.borrow())?;
        self.systems.activity = Some(activity);
        self.restore_policies.activity=Some(definition);
        Ok(())
    }
    pub(crate) fn refresh_activity(&mut self) -> Result<(), ExecutionError> {
        if let Some(activity) = &mut self.systems.activity {
            activity.refresh(&self.world.borrow())?;
        }
        Ok(())
    }

    pub(crate) fn install_dormant_archive(&mut self, saved: Option<DormantPrefabs>) -> Result<(),ExecutionError> {
        if let Some(saved) = saved {
            self.systems.activity.as_mut().ok_or_else(||failure("SDK_ACTIVITY_CHECKPOINT_INVALID","Missing activity owner"))?
                .restore_dormant(saved, &mut self.world.borrow_mut())?;
        }
        Ok(())
    }
}
