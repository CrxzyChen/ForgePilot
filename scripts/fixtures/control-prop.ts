import { validateControlMesh, type ControlMesh } from '../../studio/model/control-mesh.ts';
import type { ModelRecipe } from '../../studio/model/model-types.ts';

/** Original developer test vessel, not a Copilot-authored acceptance asset. */
export function controlPropFixture(): ModelRecipe {
  const mesh: ControlMesh = {
    schemaVersion: '1.0.0',
    vertices: [],
    edges: [],
    faces: [],
  };
  const directions = [
    'front',
    'front-right',
    'right',
    'back-right',
    'back',
    'back-left',
    'left',
    'front-left',
  ];
  // Profile continues over the lip and down the inside to a raised floor.
  const rings: Array<[string, number, number]> = [
    ['base', 0, 0.24],
    ['heel', 0.04, 0.29],
    ['belly', 0.28, 0.36],
    ['upper', 0.55, 0.31],
    ['neck', 0.7, 0.18],
    ['lip', 0.75, 0.19],
    ['inner-lip', 0.75, 0.15],
    ['inner-neck', 0.69, 0.14],
    ['inner-upper', 0.54, 0.27],
    ['inner-belly', 0.28, 0.32],
    ['floor', 0.07, 0.23],
  ];
  const vid = (ring: string, direction: string) =>
    `vertex:${ring}-${direction}`;
  for (const [ring, y, radius] of rings)
    directions.forEach((direction, i) => {
      const angle = (i * Math.PI) / 4;
      mesh.vertices.push({
        id: vid(ring, direction),
        position: [radius * Math.sin(angle), y, radius * Math.cos(angle)],
      });
    });
  const edgeIds = new Map<string, string>();
  function face(id: string, vertices: string[]) {
    const edges = vertices.map((a, i) => {
      const pair = [a, vertices[(i + 1) % vertices.length]].sort() as [
        string,
        string,
      ];
      const key = pair.join('|');
      if (!edgeIds.has(key)) {
        const edgeId = `edge:${pair[0].slice(7)}--${pair[1].slice(7)}`;
        edgeIds.set(key, edgeId);
        mesh.edges.push({ id: edgeId, vertices: pair });
      }
      return edgeIds.get(key)!;
    });
    mesh.faces.push({ id, vertices, edges });
  }
  for (let r = 0; r < rings.length - 1; r++)
    directions.forEach((direction, i) => {
      const next = directions[(i + 1) % directions.length];
      face(`face:${rings[r][0]}-${direction}`, [
        vid(rings[r][0], direction),
        vid(rings[r][0], next),
        vid(rings[r + 1][0], next),
        vid(rings[r + 1][0], direction),
      ]);
    });
  face('face:underside', directions.map((d) => vid('base', d)).reverse());
  face(
    'face:floor',
    directions.map((d) => vid('floor', d)),
  );
  return {
    schemaVersion: '1.1.0',
    generatorVersion: 'forgepilot-static-2',
    modelId: 'model:continuous-vessel',
    name: 'Continuous hollow vessel',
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
        id: 'part:vessel',
        name: 'Connected wall lip and floor',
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
