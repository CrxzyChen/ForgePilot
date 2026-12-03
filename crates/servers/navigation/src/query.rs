use crate::{MAX_ITERATIONS, MAX_PATH, QUERY_NODES, State, Task, Work};
use recastnavigation_rs::{XError, detour::*};

pub(crate) const ADMISSION_EXTENTS: [f32; 3] = [0.1, 0.3, 0.1];

#[derive(Debug)]
pub(crate) struct Query {
    // Stable filter allocation and drop order are part of the FFI lifetime boundary.
    handle: DtNavMeshQuery,
    _filter: Box<DtQueryFilter>,
    start: [f32; 3],
    target: [f32; 3],
    target_ref: DtPolyRef,
    requested_target: [f32; 3],
}
fn failure(code: &str) -> State {
    State::Failed {
        code: code.to_owned(),
    }
}
fn status_error(status: DtStatus) -> Option<State> {
    if status.out_of_nodes() {
        Some(failure("NAV_NODE_BUDGET"))
    } else if status.buffer_too_small() {
        Some(failure("NAV_PATH_BUDGET"))
    } else if status.failed() {
        Some(failure("NAV_BACKEND_FAILED"))
    } else {
        None
    }
}
impl Query {
    fn start(nav: &DtNavMesh, task: &Task) -> std::result::Result<(Self, bool), State> {
        let filter = Box::new(DtQueryFilter {
            include_flags: task.filter.include,
            exclude_flags: task.filter.exclude,
            ..Default::default()
        });
        let mut handle = DtNavMeshQuery::with_mesh(nav, QUERY_NODES)
            .map_err(|_| failure("NAV_BACKEND_FAILED"))?;
        let (a, start) = handle
            .find_nearest_poly_1(&task.start, &ADMISSION_EXTENTS, &filter)
            .map_err(|_| failure("NAV_BACKEND_FAILED"))?;
        let (b, target) = handle
            .find_nearest_poly_1(&task.target, &ADMISSION_EXTENTS, &filter)
            .map_err(|_| failure("NAV_BACKEND_FAILED"))?;
        // Detour's BV tree admits quantized candidate bounds; its nearest point
        // can therefore lie outside the requested extents. Enforce the same
        // admission box on the returned points, rather than silently snapping
        // an out-of-area destination to a distant boundary.
        let within =
            |requested: [f32; 3], nearest: [f32; 3]| {
                requested.iter().zip(nearest).zip(ADMISSION_EXTENTS).all(
                    |((&requested, nearest), extent)| (requested - nearest).abs() <= extent + 1e-5,
                )
            };
        if a == DtPolyRef::default()
            || b == DtPolyRef::default()
            || !within(task.start, start)
            || !within(task.target, target)
        {
            return Err(State::Outside);
        }
        let searching = match handle.init_sliced_find_path(a, b, &start, &target, &filter, false) {
            Ok(()) => false,
            Err(XError::InProgress) => true,
            Err(_) => return Err(failure("NAV_BACKEND_FAILED")),
        };
        Ok((
            Self {
                handle,
                _filter: filter,
                start,
                target,
                target_ref: b,
                requested_target: task.target,
            },
            searching,
        ))
    }
    fn finish(&mut self) -> State {
        let mut corridor = [DtPolyRef::default(); MAX_PATH];
        let (status, count) = self.handle.finalize_sliced_find_path_status(&mut corridor);
        if count > MAX_PATH {
            return failure("NAV_BACKEND_FAILED");
        }
        if let Some(fail) = status_error(status) {
            return fail;
        }
        if !status.succeeded() {
            return failure("NAV_BACKEND_FAILED");
        }
        if status.partial() || corridor[..count].last() != Some(&self.target_ref) {
            return State::Unreachable;
        }
        let mut points = [[0.0; 3]; MAX_PATH];
        let (status, count) = self.handle.find_straight_path_status(
            &self.start,
            &self.target,
            &corridor[..count],
            &mut points,
            None,
            None,
            0,
        );
        if count > MAX_PATH {
            return failure("NAV_BACKEND_FAILED");
        }
        if let Some(fail) = status_error(status) {
            return fail;
        }
        if !status.succeeded() || status.partial() || count == 0 {
            return failure("NAV_BACKEND_FAILED");
        }
        // The admitted semantic destination is authoritative; Detour height
        // quantization must not turn it into a floating physical destination.
        points[count - 1] = self.requested_target;
        State::Ready {
            points: points[..count].to_vec(),
        }
    }
}

pub(crate) fn advance(nav: &DtNavMesh, task: &mut Task, work: &mut Work) {
    if matches!(task.state, State::Queued) {
        work.query_starts += 1;
        match Query::start(nav, task) {
            Ok((mut query, searching)) => {
                if searching {
                    task.state = State::Searching;
                    task.query = Some(query);
                } else {
                    task.state = query.finish();
                    work.completed += 1;
                }
            }
            Err(state) => {
                task.state = state;
                work.completed += 1;
            }
        }
        return;
    }
    if !matches!(task.state, State::Searching) {
        return;
    }
    let query = task.query.as_mut().expect("search state owns query");
    let (status, done) = query.handle.update_sliced_find_path_status(1);
    task.iterations += done;
    work.iterations += done as u64;
    let state = if done > 1 || (status.in_progress() && done == 0) {
        Some(failure("NAV_BACKEND_FAILED"))
    } else if let Some(fail) = status_error(status) {
        Some(fail)
    } else if status.succeeded() {
        Some(query.finish())
    } else if !status.in_progress() {
        Some(failure("NAV_BACKEND_FAILED"))
    } else if task.iterations >= MAX_ITERATIONS {
        Some(failure("NAV_ITERATION_BUDGET"))
    } else {
        None
    };
    if let Some(state) = state {
        task.state = state;
        task.query = None;
        work.completed += 1;
    }
}
