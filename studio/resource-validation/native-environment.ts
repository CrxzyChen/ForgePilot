import type { SceneObjectDocument } from "../contracts/scene-documents.ts";
import type { RuntimeAssetReference } from "../contracts/runtime-session-protocol.ts";
import type { NativeEnvironment } from "../contracts/native-environment.ts";
import { ProjectError } from "../contracts/project.ts";
export function selectedEnvironment(
  object: Pick<SceneObjectDocument, "components">,
  catalog: ReadonlyMap<string, RuntimeAssetReference>,
): NativeEnvironment | undefined {
  const rows = object.components.filter((c) => c.type === "render:environment"),
    lights = object.components.filter(
      (c) => c.type === "render:directional-light",
    );
  const fail = (): never => {
    throw new ProjectError(
      "NATIVE_ENVIRONMENT_INVALID",
      "Environment /1 requires one directional owner, a versioned image and bounded linear settings.",
    );
  };
  if (rows.length > 1 || (rows.length && lights.length !== 1)) fail();
  for (const row of rows) {
    const v = row.data,
      t = v.tint as Record<string, unknown> | undefined;
    if (
      Object.keys(v).length !== 5 ||
      v.version !== "native-environment/1" ||
      typeof v.image !== "string" ||
      typeof v.intensity !== "number" ||
      !Number.isFinite(v.intensity) ||
      v.intensity < 0 ||
      v.intensity > 8 ||
      typeof v.rotationDegrees !== "number" ||
      !Number.isFinite(v.rotationDegrees) ||
      Math.abs(v.rotationDegrees) > 360 ||
      !t ||
      typeof t !== "object" ||
      Array.isArray(t) ||
      Object.keys(t).length !== 3 ||
      !["x", "y", "z"].every(
        (k) => {
          const channel = t[k];
          return typeof channel === "number" && Number.isFinite(channel) && channel >= 0 && channel <= 1;
        },
      )
    )
      fail();
    const image = catalog.get(v.image as string);
    if (
      !image ||
      image.kind !== "image" ||
      !/^.*\.(png|jpe?g)$/iu.test(image.projectPath) ||
      !/^[a-f0-9]{64}$/u.test(image.sourceHash ?? "")
    )
      fail();
    if (row.enabled) {
      if (!lights[0].enabled) fail();
      return {
        version: "native-environment/1",
        image: image!,
        intensity: v.intensity as number,
        rotationDegrees: v.rotationDegrees as number,
        tint: ["x", "y", "z"].map((k) => t![k]) as [
          number,
          number,
          number,
        ],
      };
    }
  }
}
