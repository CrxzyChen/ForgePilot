## 2D authoring rules

- Use registered 2D components admitted by Game SDK builtin/capability selection. Editor registration alone does not establish runtime support.
- Positions are continuous scene units unless a project-specific grid Component explicitly defines snapping.
- Preserve deterministic object ordering and camera-independent simulation.
- Use input actions rather than physical key codes in gameplay behavior.
