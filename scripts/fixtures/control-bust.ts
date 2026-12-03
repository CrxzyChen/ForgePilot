import type { ControlMesh } from '../../studio/model/control-mesh.ts';
import { validateControlMesh } from '../../studio/model/control-mesh.ts';
import type { ModelRecipe } from '../../studio/model/model-types.ts';

/** Developer geometry fixture, NOT the Copilot-authored acceptance character. */
export function controlBustFixture(): ModelRecipe {
  const directions = [
    'front',
    'front-r1',
    'front-r2',
    'front-r3',
    'right',
    'back-r3',
    'back-r2',
    'back-r1',
    'back',
    'back-l1',
    'back-l2',
    'back-l3',
    'left',
    'front-l3',
    'front-l2',
    'front-l1',
  ];
  const rings: Array<[string, number, number, number, number, number]> = [
    ['chest', 0, 0.2, 0.1, 0, 0],
    ['shoulder', 0.09, 0.24, 0.095, 0, 0],
    ['trapezius', 0.16, 0.12, 0.075, 0, 0],
    ['neck-base', 0.2, 0.065, 0.058, 0, 0],
    ['neck', 0.27, 0.061, 0.06, 0, 0],
    ['chin', 0.3, 0.052, 0.075, 0.022, 0],
    ['jaw', 0.34, 0.083, 0.081, 0.015, 0],
    ['cheek', 0.4, 0.1, 0.088, 0.01, 0.005],
    ['nose', 0.43, 0.099, 0.09, 0.008, 0.035],
    ['eye', 0.46, 0.1, 0.092, 0.004, 0.004],
    ['brow', 0.485, 0.1, 0.093, 0.003, 0.01],
    ['forehead', 0.53, 0.099, 0.094, 0, 0],
    ['crown', 0.58, 0.079, 0.078, 0, 0],
    ['top', 0.615, 0.032, 0.035, 0, 0],
  ];
  const mesh: ControlMesh = {
    schemaVersion: '1.0.0',
    vertices: [],
    edges: [],
    faces: [],
  };
  const vertexId = (ring: string, direction: string) =>
    `vertex:${ring}-${direction}`;
  for (const [name, y, width, depth, center, nose] of rings)
    directions.forEach((direction, i) => {
      const angle = (i * Math.PI) / 8;
      mesh.vertices.push({
        id: vertexId(name, direction),
        position: [
          width * Math.sin(angle),
          y,
          center + depth * Math.cos(angle) + (i === 0 ? nose : 0),
        ],
      });
    });
  const edgeIds = new Map<string, string>();
  const face = (id: string, vertices: string[]) => {
    const edges = vertices.map((v, i) => {
      const pair = [v, vertices[(i + 1) % vertices.length]].sort();
      const key = pair.join('|');
      if (!edgeIds.has(key)) {
        const edgeId = `edge:${pair[0].slice(7)}--${pair[1].slice(7)}`;
        edgeIds.set(key, edgeId);
        mesh.edges.push({ id: edgeId, vertices: pair as [string, string] });
      }
      return edgeIds.get(key)!;
    });
    mesh.faces.push({ id, vertices, edges });
  };
  for (let r = 0; r < rings.length - 1; r++)
    directions.forEach((direction, i) => {
      const next = directions[(i + 1) % directions.length];
      face(`face:${rings[r][0]}-${direction}`, [
        vertexId(rings[r][0], direction),
        vertexId(rings[r][0], next),
        vertexId(rings[r + 1][0], next),
        vertexId(rings[r + 1][0], direction),
      ]);
    });
  face('face:base', directions.map((d) => vertexId(rings[0][0], d)).reverse());
  face(
    'face:crown',
    directions.map((d) => vertexId(rings.at(-1)![0], d)),
  );
  return {
    schemaVersion: '1.1.0',
    generatorVersion: 'forgepilot-static-2',
    modelId: 'model:continuous-bust',
    name: 'Developer continuous bust fixture',
    units: 'meters',
    coordinateSystem: 'right-handed-y-up',
    parameters: [],
    materials: [
      {
        id: 'material:clay',
        name: 'Neutral clay',
        baseColor: [0.65, 0.65, 0.65, 1],
      },
    ],
    parts: [
      {
        id: 'part:bust',
        name: 'Continuous shoulder neck face',
        parentId: null,
        materialId: 'material:clay',
        transform: {
          translation: [0, 0, 0],
          rotation: [0, 0, 0, 1],
          scale: [1, 1, 1],
        },
        geometry: {
          kind: 'controlMesh',
          mesh: validateControlMesh(mesh),
          shading: 'smooth',
          subdivision: 2,
        },
      },
    ],
  };
}
