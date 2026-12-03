import type { SceneObjectDocument } from '../contracts/scene-documents.ts';

export type ProjectComponentFields = ReadonlyMap<
  string,
  ReadonlyArray<{ name: string }>
>;

/** Iterate without accumulating errors. A structural inspection reports all
 * affected instances, whereas package admission stops at the first one. */
export function* uninitializedComponentFields(
  objects: readonly SceneObjectDocument[],
  types: ProjectComponentFields,
) {
  for (const object of objects) {
    for (const component of object.components) {
      const fields = types.get(component.type);
      if (!fields) continue;
      const missingFields = fields
        .filter((field) => !Object.hasOwn(component.data, field.name))
        .map((field) => field.name);
      if (missingFields.length)
        yield {
          objectId: object.id,
          componentId: component.id,
          componentType: component.type,
          missingFields,
        };
    }
  }
}
