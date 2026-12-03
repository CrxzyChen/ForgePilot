use crate::{Error, Result, State, Token, World, point_valid};
use glam::Vec3;
use serde::{Deserialize, Serialize};

pub(crate) const BLOCKED_LIMIT: u16 = 180;
const MIN_PROGRESS: f32 = 0.001;

#[cfg(test)]
#[test]
fn grounded_surface_corner_progresses_without_accepting_a_different_floor_or_early_destination() {
    let geometry = crate::Geometry {
        vertices: vec![
            [-10., 0., -10.],
            [-10., 0., 10.],
            [10., 0., -10.],
            [10., 0., 10.],
        ],
        triangles: vec![[0, 1, 2], [2, 1, 3]],
        areas: vec![],
    };
    let (mut world, _) = World::new_with_surface(
        "nav:grounded".into(),
        &geometry,
        crate::Config::default(),
        vec!["agent:a".into()],
        |_| {},
    )
    .unwrap();
    let token = world
        .request(
            "agent:a",
            [-3., 0.1, 0.],
            [3., 0.1, 0.],
            crate::Filter::default(),
        )
        .unwrap();
    world
        .agents
        .get_mut("agent:a")
        .unwrap()
        .task
        .as_mut()
        .unwrap()
        .state = State::Ready {
        points: vec![[-3., 0.1, 0.], [0., 0.3, 0.], [3., 0.1, 0.]],
    };
    let settings = FollowSettings {
        speed: 3.,
        arrival_distance: 0.18,
    };
    let high = world.follow(&token, [0., 1., 0.], settings).unwrap();
    assert_eq!(high.state, FollowState::Moving);
    assert_eq!(world.task(&token).unwrap().corner, 1);
    let grounded = world.follow(&token, [0., 0.1, 0.], settings).unwrap();
    assert_eq!(world.task(&token).unwrap().corner, 2);
    assert!(grounded.translation[0] > 0.);
    assert_eq!(
        world.follow(&token, [3., 1., 0.], settings).unwrap().state,
        FollowState::Moving
    );
    assert_eq!(
        world.follow(&token, [3., 0.1, 0.], settings).unwrap().state,
        FollowState::Arrived
    );
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Progress {
    pub corner: usize,
    // Preserve f32 exactly across JSON saves; short decimal parsing can round
    // a tie by one ULP and change the progress threshold/terminal Tick.
    pub best_distance_bits: u32,
    pub idle_steps: u16,
    pub last_tick: u64,
}

#[derive(Debug, Clone, Copy)]
pub struct FollowSettings {
    pub speed: f32,
    pub arrival_distance: f32,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum FollowState {
    Waiting,
    Moving,
    Arrived,
    Stopped,
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Follow {
    pub state: FollowState,
    pub translation: [f32; 3],
}
impl World {
    /// Internal engine steering. Supply the actual body position mapped to its
    /// navigation anchor, then submit this displacement to the collision solver.
    /// Zero displacement means no navigation motion command; submitting it to a
    /// grounding controller could move a cancelled character as a side effect.
    /// The bounded cursor is owned by the request, not game script or the renderer.
    pub fn follow(
        &mut self,
        token: &Token,
        position: [f32; 3],
        settings: FollowSettings,
    ) -> Result<Follow> {
        if !point_valid(position)
            || !settings.speed.is_finite()
            || !(0.01..=100.).contains(&settings.speed)
            || !settings.arrival_distance.is_finite()
            || !(0.001..=1.).contains(&settings.arrival_distance)
        {
            return Err(Error::new("NAV_FOLLOW_INVALID"));
        }
        self.task(token)?;
        // A rasterized floor can differ from the physical support surface by
        // one height cell. Keep horizontal corners precise, while allowing
        // that bounded vertical error. Destination arrival remains 3D below.
        let corner_height_tolerance = self.config.cell_height + 0.01;
        let surface = match &self.mesh {
            crate::Mesh::Single { base, .. } => base.surface.as_ref(),
            crate::Mesh::Regions(_) => None,
        };
        let task = self
            .agents
            .get_mut(&token.agent)
            .and_then(|a| a.task.as_mut())
            .expect("validated task");
        let stationary = |state| Follow {
            state,
            translation: [0.; 3],
        };
        let points = match &task.state {
            State::Queued | State::Searching => return Ok(stationary(FollowState::Waiting)),
            State::Ready { points } => points,
            _ => return Ok(stationary(FollowState::Stopped)),
        };
        let position = Vec3::from_array(position);
        // The first point is the captured query anchor, not a waypoint. The
        // actual body may have moved while a sliced search was pending; steering
        // back toward that obsolete pose can deadlock against another body.
        if task.corner == 0 && points.len() > 1 {
            task.corner = 1;
        }
        // At most MAX_PATH corners; corner progression uses actual position only.
        while task.corner + 1 < points.len() {
            let mut delta = Vec3::from_array(points[task.corner]) - position;
            if self.planar.is_some(){delta.y=0.;}
            // On a selected deformable ground surface the controller owns
            // support height. A quantized path corner must not trap a grounded
            // body at identical XZ. Keep the original floor admission bound,
            // check the actual source support, and keep final arrival 3D.
            let same_support = if let Some(surface) = surface {
                (position.y - surface.sample(points[task.corner])?).abs()
                    <= crate::query::ADMISSION_EXTENTS[1]
            } else {
                delta.y.abs() <= corner_height_tolerance
            };
            if delta.x * delta.x + delta.z * delta.z > 0.01 * 0.01 || !same_support {
                break;
            }
            task.corner += 1;
        }
        let mut delta = Vec3::from_array(points[task.corner]) - position;
        if self.planar.is_some(){delta.y=0.;}
        let distance = delta.length();
        if task.corner + 1 == points.len() && distance <= settings.arrival_distance {
            return Ok(stationary(FollowState::Arrived));
        }
        Ok(Follow {
            state: FollowState::Moving,
            translation: (delta * ((settings.speed / 60.).min(distance) / distance)).to_array(),
        })
    }

    /// Authoritative runtime step, using the solver's ordered Tick, never wall
    /// clock time. Low-level steering reads do not advance failure progress.
    pub fn follow_step(
        &mut self,
        token: &Token,
        position: [f32; 3],
        settings: FollowSettings,
        tick: u64,
    ) -> Result<Follow> {
        if tick > 9_007_199_254_740_991 {
            return Err(Error::new("NAV_FOLLOW_INVALID"));
        }
        if self
            .task(token)?
            .follow_progress
            .as_ref()
            .is_some_and(|p| p.last_tick > tick)
        {
            return Err(Error::new("NAV_FOLLOW_INVALID"));
        }
        let result = self.follow(token, position, settings)?;
        let task = self
            .agents
            .get_mut(&token.agent)
            .and_then(|a| a.task.as_mut())
            .expect("validated task");
        if result.state == FollowState::Arrived {
            task.follow_progress = None;
            return Ok(result);
        }
        if result.state != FollowState::Moving {
            return Ok(result);
        }
        if task
            .follow_progress
            .as_ref()
            .is_some_and(|p| p.last_tick == tick)
        {
            return Ok(result);
        }
        self.work.follow_samples += 1;
        let State::Ready { points } = &task.state else {
            unreachable!()
        };
        let mut delta = Vec3::from_array(points[task.corner])-Vec3::from_array(position);
        if self.planar.is_some(){delta.y=0.;}
        let distance = delta.length();
        match &mut task.follow_progress {
            Some(progress) if progress.corner == task.corner => {
                if distance + MIN_PROGRESS <= f32::from_bits(progress.best_distance_bits) {
                    progress.best_distance_bits = distance.to_bits();
                    progress.idle_steps = 0;
                } else {
                    progress.idle_steps += 1;
                }
                progress.last_tick = tick;
            }
            progress => {
                *progress = Some(Progress {
                    corner: task.corner,
                    best_distance_bits: distance.to_bits(),
                    idle_steps: 0,
                    last_tick: tick,
                });
            }
        }
        if task
            .follow_progress
            .as_ref()
            .is_some_and(|p| p.idle_steps == BLOCKED_LIMIT)
        {
            task.state = State::Failed {
                code: "NAV_FOLLOW_BLOCKED".into(),
            };
            self.work.follow_terminal_failures += 1;
            return Ok(Follow {
                state: FollowState::Stopped,
                translation: [0.; 3],
            });
        }
        Ok(result)
    }
}
