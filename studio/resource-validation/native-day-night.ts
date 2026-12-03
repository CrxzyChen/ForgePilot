import { DAY_NIGHT_DESCRIPTOR, NIGHT_LIGHT_DESCRIPTOR } from "../contracts/native-day-night.ts";
import type { SceneObjectDocument } from "../contracts/scene-documents.ts";
import { ProjectError } from "../contracts/project.ts";

/** Independent compiler admission; does not establish native delivery. */
export function selectedDayNight(object: Pick<SceneObjectDocument, "components">) {
  const result = { day: false, night: false };
  for (const [schema, owner, key] of [
    [DAY_NIGHT_DESCRIPTOR, "render:directional-light", "day"],
    [NIGHT_LIGHT_DESCRIPTOR, "render:point-light", "night"],
  ] as const) {
    const rows = object.components.filter(c => c.type === schema.type);
    const owners = object.components.filter(c => c.type === owner);
    const fail = (): never => { throw new ProjectError("NATIVE_DAY_NIGHT_INVALID", "Versioned, bounded settings require one matching light owner; image and procedural environments are exclusive."); };
    if (rows.length > 1 || (rows.length && owners.length !== 1)) fail();
    for (const row of rows) {
      if (Object.keys(row.data).length !== schema.fields.length) fail();
      for (const field of schema.fields) {
        const v = row.data[field.name];
        if (field.type === "string") { if (v !== field.default) fail(); }
        else {
          const range = field.constraints as { minimum: number; maximum: number };
          if (typeof v !== "number" || !Number.isFinite(v) || v < range.minimum || v > range.maximum) fail();
        }
      }
      if (key === "day" && (!Number.isSafeInteger(row.data.periodTicks) || !Number.isSafeInteger(row.data.anchorTick) || (row.data.startHour as number) >= 24)) fail();
      if (row.enabled) {
        if (!owners[0].enabled || (key === "day" && object.components.some(c => c.type === "render:environment" && c.enabled))) fail();
        result[key] = true;
      }
    }
  }
  return result;
}
