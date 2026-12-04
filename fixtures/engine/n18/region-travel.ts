import {
  defineBehavior,
  defineSystem,
  type GameContext,
  type SemanticId,
} from '@aigame/sdk';

type Journey = {
  births: number;
  trips: number;
  held: boolean;
  x: number;
  target: number;
  visited: number[];
};
export const manager = defineSystem({
  onFixedUpdate(c) {
    const s = (c.getState() ?? {
      births: 0,
      trips: 0,
      held: false,
      x: 0,
      target: 0,
      visited: [0],
    }) as Journey;
    const down = Number(c.readInput('input:wave-toggle') || 0) !== 0;
    const pressed = down && !s.held;
    for (let batch = 0; batch < 4 && s.births < 128; batch++) {
      const id: SemanticId =
        s.births === 0 ? 'wave:companion' : `wave:resident-${s.births}`;
      c.instantiatePrefab('prefab:wave', id);
      s.births++;
    }
    if (pressed && s.x === 20000 && s.births === 128) {
      c.instantiatePrefab('prefab:wave', 'wave:resident-128');
      s.births++;
    } else if (pressed) {
      s.target = s.target === 0 ? 20000 : 0;
      s.trips++;
    }
    if (s.x !== s.target) {
      s.x += Math.sign(s.target - s.x) * 1000;
      c.writeField('test:focus', 'instance:transform3d', '/position/x', s.x);
      c.writeField('test:camera', 'instance:transform3d', '/position/x', s.x);
      if (s.visited.length < 64) s.visited.push(s.x);
    }
    s.held = down;
    c.setState(s);
  },
});

function local() {
  return defineSystem({
    onFixedUpdate(c) {
      c.setState(Number(c.getState() || 0) + 1);
    },
  });
}
export const west = local();
export const east = local();

function increment(
  c: GameContext,
  object: SemanticId,
  component: SemanticId,
  field: string,
) {
  c.writeField(
    object,
    component,
    field,
    Number(c.readField(object, component, field)) + 1,
  );
}
function residentRole(c: GameContext) {
  if (c.behavior?.version !== 'native-object-behavior/3') {
    throw Error('Resident prefab requires Behavior/3');
  }
  return c.behavior;
}

export const actor = defineBehavior({
  onInitialize(c) {
    const b = residentRole(c);
    increment(c, b.object, b.stateComponent, '/initializations');
    if (b.parent) return;
    if (b.object === 'wave:companion') {
      c.writeField(b.object, 'travel:transform', '/position/z', 2);
    } else {
      const index = Number(b.object.slice('wave:resident-'.length)) - 1;
      const homeX = b.object === 'wave:resident-128' ? 20000 : 0;
      c.writeField(
        b.object,
        'travel:transform',
        '/position/x',
        homeX + ((index % 8) - 3.5) * 0.4,
      );
      c.writeField(
        b.object,
        'travel:transform',
        '/position/z',
        -2 - Math.floor(index / 8),
      );
    }
  },
  onFixedUpdate(c) {
    const b = residentRole(c);
    if (b.object === 'wave:companion')
      c.writeField(
        b.object,
        'travel:transform',
        '/position/x',
        c.readField('test:focus', 'instance:transform3d', '/position/x'),
      );
    increment(c, b.object, b.stateComponent, '/steps');
  },
  onRestore(c) {
    const b = residentRole(c);
    increment(c, b.object, b.stateComponent, '/restores');
  },
});

export const slots = defineSystem({
  onFixedUpdate(c) {
    const pending = c.getState() as SemanticId | null;
    if (pending) {
      const receipt = c.takePersistenceResult!(pending);
      if (receipt?.outcome.status === 'failed')
        throw Error(JSON.stringify(receipt));
      if (receipt) c.setState(null);
    }
    for (const event of c.inputEvents()) {
      if (Number(event.value) !== 1) continue;
      if (event.action === 'input:save') c.setState(c.requestSave!('campaign'));
      if (event.action === 'input:load') c.requestLoad!('campaign');
      if (event.action === 'input:proof') c.setState(c.requestSave!('proof'));
    }
  },
});
