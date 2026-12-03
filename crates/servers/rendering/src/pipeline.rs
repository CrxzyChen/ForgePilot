//! Bounded dependency schedule. Acquisition is resource availability, not a pass kind.
#[derive(Clone, Debug)]
pub struct Access {
    pub reads: Vec<&'static str>,
    pub writes: Vec<&'static str>,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Step {
    Pass(usize),
    Acquire,
}
#[derive(Debug)]
pub struct Plan {
    pub steps: Vec<Step>,
}
#[derive(Default)]
pub struct Execution {
    next: usize,
    failed: bool,
}
impl Plan {
    pub fn advance(
        &self,
        state: &mut Execution,
        output_ready: bool,
        mut encode: impl FnMut(usize) -> Result<(), String>,
    ) -> Result<(), String> {
        if state.failed {
            return Err("RENDER_PIPELINE_FRAME_FAILED".into());
        }
        while let Some(step) = self.steps.get(state.next) {
            match *step {
                Step::Acquire if !output_ready => return Ok(()),
                Step::Acquire => {}
                Step::Pass(i) => {
                    if let Err(e) = encode(i) {
                        state.failed = true;
                        return Err(e);
                    }
                }
            }
            state.next += 1;
        }
        Ok(())
    }
    pub fn complete(&self, state: &Execution) -> bool {
        !state.failed && state.next == self.steps.len()
    }
}
pub fn compile(
    nodes: &[&Access],
    imported: &[&str],
    deferred: &[&str],
) -> Result<Plan, String> {
    if nodes.is_empty() || nodes.len() > 32 {
        return Err("RENDER_PIPELINE_PASS_CAPACITY".into());
    }
    let imports = imported.iter().chain(deferred).copied().collect::<Vec<_>>();
    for (i, r) in imports.iter().enumerate() {
        if imports[..i].contains(r) {
            return Err(format!("RENDER_PIPELINE_IMPORT_DUPLICATE:{r}"));
        }
    }
    for (i, node) in nodes.iter().enumerate() {
        for (slot, target) in node.writes.iter().enumerate() {
            if node.reads.contains(target) {
                return Err(format!("RENDER_PIPELINE_ATTACHMENT_FEEDBACK:{target}"));
            }
            if imports.contains(target)
                || node.writes[..slot].contains(target)
                || nodes[..i].iter().any(|n| n.writes.contains(target))
            {
                return Err(format!("RENDER_PIPELINE_MULTIPLE_WRITERS:{target}"));
            }
        }
        for target in &node.reads {
            if !imports.contains(target) && !nodes.iter().any(|n| n.writes.contains(target)) {
                return Err(format!("RENDER_PIPELINE_INPUT_MISSING:{target}"));
            }
        }
    }
    let mut order: Vec<usize> = Vec::with_capacity(nodes.len());
    let mut steps = Vec::with_capacity(nodes.len() + 1);
    let mut acquired = false;
    while order.len() != nodes.len() {
        let next = nodes
            .iter()
            .enumerate()
            .find(|(i, node)| {
                !order.contains(i)
                    && node.reads.iter().all(|input| {
                        imported.contains(input)
                            || (acquired && deferred.contains(input))
                            || order.iter().any(|&j| nodes[j].writes.contains(input))
                    })
            })
            .map(|(i, _)| i);
        if let Some(i) = next {
            order.push(i);
            steps.push(Step::Pass(i));
        } else if !acquired && !deferred.is_empty() {
            acquired = true;
            steps.push(Step::Acquire);
        } else {
            return Err("RENDER_PIPELINE_DEPENDENCY_CYCLE".into());
        }
    }
    Ok(Plan { steps })
}

#[cfg(test)]
mod tests {
    use super::*;
    fn compile(nodes: &[Access], imported: &[&str]) -> Result<Vec<usize>, String> {
        super::compile(&nodes.iter().collect::<Vec<_>>(), imported, &[]).map(|p| {
            p.steps
                .into_iter()
                .filter_map(|s| if let Step::Pass(i) = s { Some(i) } else { None })
                .collect()
        })
    }
    #[test]
    fn shadow_producer_and_acquire_boundary() {
        let nodes = [
            Access {
                reads: vec!["scene", "output"],
                writes: vec!["display"],
            },
            Access {
                reads: vec!["capture"],
                writes: vec!["scene"],
            },
            Access {
                reads: vec!["shadow"],
                writes: vec!["capture"],
            },
            Access {
                reads: vec![],
                writes: vec!["shadow"],
            },
            Access {
                reads: vec!["display"],
                writes: vec!["copy"],
            },
        ];
        let refs = nodes.iter().collect::<Vec<_>>();
        assert_eq!(
            super::compile(&refs, &[], &["output"]).unwrap().steps,
            [
                Step::Pass(3),
                Step::Pass(2),
                Step::Pass(1),
                Step::Acquire,
                Step::Pass(0),
                Step::Pass(4)
            ]
        );
        assert!(
            super::compile(&refs, &[], &[])
                .err()
                .unwrap()
                .contains("INPUT_MISSING")
        );
        // Command kind does not constrain ordering: raster -> compute -> raster.
        // An independent node declared later must run before output acquisition.
        let nodes = [
            Access {
                reads: vec!["output"],
                writes: vec!["raster"],
            },
            Access {
                reads: vec!["raster"],
                writes: vec!["compute"],
            },
            Access {
                reads: vec!["compute"],
                writes: vec!["final"],
            },
            Access {
                reads: vec![],
                writes: vec!["independent"],
            },
        ];
        assert_eq!(
            super::compile(&nodes.iter().collect::<Vec<_>>(), &[], &["output"])
                .unwrap()
                .steps,
            [
                Step::Pass(3),
                Step::Acquire,
                Step::Pass(0),
                Step::Pass(1),
                Step::Pass(2)
            ]
        );
        assert!(
            super::compile(&refs, &["output"], &["output"])
                .err()
                .unwrap()
                .contains("IMPORT_DUPLICATE")
        );
        let plan = super::compile(&refs, &[], &["output"]).unwrap();
        let mut state = Execution::default();
        let mut seen = vec![];
        plan.advance(&mut state, false, |i| {
            seen.push(i);
            Ok(())
        })
        .unwrap();
        assert_eq!(seen, [3, 2, 1]);
        assert!(!plan.complete(&state));
        assert_eq!(
            plan.advance(&mut state, true, |_| Err("ENCODING_FAILED".into()))
                .unwrap_err(),
            "ENCODING_FAILED"
        );
        assert!(
            plan.advance(&mut state, true, |_| panic!("failed frame retried"))
                .unwrap_err()
                .contains("FRAME_FAILED")
        );
        assert!(!plan.complete(&state));
    }
    #[test]
    fn dependency_order_and_invalid_compositions() {
        let main = Access {
            reads: vec!["a", "b"],
            writes: vec!["output"],
        };
        let a = Access {
            reads: vec!["external"],
            writes: vec!["a"],
        };
        let b = Access {
            reads: vec!["a"],
            writes: vec!["b"],
        };
        assert_eq!(
            compile(&[main.clone(), b.clone(), a.clone()], &["external"]).unwrap(),
            vec![2, 1, 0]
        );
        assert!(
            compile(&[a.clone()], &[])
                .unwrap_err()
                .contains("INPUT_MISSING")
        );
        assert!(
            compile(&[a.clone(), a.clone()], &["external"])
                .unwrap_err()
                .contains("MULTIPLE_WRITERS")
        );
        assert!(
            compile(
                &[Access {
                    reads: vec!["a"],
                    writes: vec!["a"]
                }],
                &[]
            )
            .unwrap_err()
            .contains("FEEDBACK")
        );
        assert!(
            compile(
                &[
                    Access {
                        reads: vec!["b"],
                        writes: vec!["a"]
                    },
                    b.clone()
                ],
                &[]
            )
            .unwrap_err()
            .contains("CYCLE")
        );
        assert!(
            compile(
                &[Access {
                    reads: vec![],
                    writes: vec!["external"]
                }],
                &["external"]
            )
            .is_err()
        );
        assert!(
            compile(
                &vec![
                    Access {
                        reads: vec![],
                        writes: vec![]
                    };
                    33
                ],
                &[]
            )
            .is_err()
        );
    }
}
