import { readGlbContainer } from "../../model/model-glb-container.ts";
import { setTimeout as delay } from "node:timers/promises";
import { ProjectError } from "../../contracts/project.ts";
import type {
  AssetModelDefinition,
  AssetCandidateMedia,
} from "../../contracts/commands/asset-jobs.ts";

export const tripoModels: AssetModelDefinition[] = [
  "v3.1-20260211",
  "v3.0-20250812",
].map((id) => ({
  id,
  label: `Tripo ${id}`,
  kind: "threeD",
  adapter: "tripo",
  maxVariants: 1,
  defaults: { texture: true, pbr: true, face_limit: 20000 },
}));
// Explicit processing entries; the generation default above is unchanged.
tripoModels.push(
  {
    id: "v3.0-20260909",
    label: "Tripo 人形自动绑定 v3.0",
    kind: "threeD",
    adapter: "tripo",
    maxVariants: 1,
    defaults: { operation: "rig", rig_type: "biped", spec: "mixamo" },
  },
  {
    id: "retarget-v3",
    label: "Tripo 动作重定向 API v3",
    kind: "threeD",
    adapter: "tripo",
    maxVariants: 1,
    defaults: { operation: "retarget", animate_in_place: true },
  },
  {
    id: "retopology-v3.0",
    label: "Tripo 拓扑整理 v3.0",
    kind: "threeD",
    adapter: "tripo",
    maxVariants: 1,
    defaults: {
      operation: "retopology",
      face_limit: 12000,
      quad: false,
      smart_uv: true,
      bake: true,
    },
  },
);

const taskId = /^[a-zA-Z0-9_-]{1,160}$/u;
const presets = new Set(
  [
    "idle",
    "walk",
    "run",
    "dive",
    "climb",
    "jump",
    "slash",
    "shoot",
    "hurt",
    "fall",
    "turn",
  ].map((v) => `preset:${v}`),
);
export const tripoParameterNames = [
  "imagePath",
  "imageSha256",
  "texture",
  "pbr",
  "face_limit",
  "generate_parts",
  "operation",
  "inputTaskId",
  "rig_type",
  "spec",
  "animations",
  "animate_in_place",
  "quad",
  "smart_uv",
  "bake",
];

export function validateTripoParameters(
  parameters: Record<string, string | number | boolean>,
): void {
  if (parameters.operation !== undefined) {
    const op = parameters.operation;
    const allowed =
      op === "rig"
        ? ["operation", "inputTaskId", "rig_type", "spec"]
        : op === "retarget"
          ? ["operation", "inputTaskId", "animations", "animate_in_place"]
          : op === "retopology"
            ? [
                "operation",
                "inputTaskId",
                "face_limit",
                "quad",
                "smart_uv",
                "bake",
              ]
            : [];
    const fail = () => {
      throw new ProjectError(
        "ASSET_JOB_PARAMETER_INVALID",
        "Tripo 后处理参数无效或混用了生成参数。",
      );
    };
    if (
      !allowed.length ||
      Object.keys(parameters).some((k) => !allowed.includes(k)) ||
      typeof parameters.inputTaskId !== "string" ||
      !taskId.test(parameters.inputTaskId)
    )
      fail();
    if (
      op === "rig" &&
      (parameters.rig_type !== "biped" ||
        !["tripo", "mixamo", "actorcore", "unity", "unreal", "vrm"].includes(
          String(parameters.spec),
        ))
    )
      fail();
    if (op === "retarget") {
      const clips =
        typeof parameters.animations === "string"
          ? parameters.animations.split(",")
          : [];
      if (
        !clips.length ||
        clips.length > 5 ||
        new Set(clips).size !== clips.length ||
        clips.some((v) => !presets.has(v)) ||
        typeof parameters.animate_in_place !== "boolean"
      )
        fail();
    }
    if (
      op === "retopology" &&
      (!Number.isInteger(parameters.face_limit) ||
        Number(parameters.face_limit) < 500 ||
        Number(parameters.face_limit) > (parameters.quad ? 10000 : 20000) ||
        ["quad", "smart_uv", "bake"].some(
          (k) => typeof parameters[k] !== "boolean",
        ))
    )
      fail();
    return;
  }
  for (const [key, value] of Object.entries(parameters)) {
    const valid =
      key === "imageSha256"
        ? typeof value === "string" && /^[a-f0-9]{64}$/u.test(value)
        : key === "imagePath"
          ? typeof value === "string" && value.length > 0
          : key === "face_limit"
            ? Number.isInteger(value) &&
              Number(value) >= 500 &&
              Number(value) <= 100000
            : ["texture", "pbr", "generate_parts"].includes(key) &&
              typeof value === "boolean";
    if (!valid)
      throw new ProjectError(
        "ASSET_JOB_PARAMETER_INVALID",
        `Tripo 参数无效：${key}`,
      );
  }
  if (
    parameters.generate_parts === true &&
    (parameters.texture !== false || parameters.pbr !== false)
  )
    throw new ProjectError(
      "ASSET_JOB_PARAMETER_INVALID",
      "Tripo 分部件生成要求 texture=false 且 pbr=false。",
    );
}

export function inspectGlb(bytes: Buffer): AssetCandidateMedia {
  const { document } = readGlbContainer(bytes);
  const gltf = document as {
    asset?: { version?: string };
    meshes?: unknown[];
    materials?: unknown[];
    animations?: unknown[];
    buffers?: { uri?: string }[];
    images?: { uri?: string }[];
  };
  if (
    gltf.asset?.version !== "2.0" ||
    !Array.isArray(gltf.meshes) ||
    !gltf.meshes.length ||
    [...(gltf.buffers ?? []), ...(gltf.images ?? [])].some(
      (item: { uri?: string }) => item.uri && !item.uri.startsWith("data:"),
    )
  )
    throw new ProjectError(
      "ASSET_PROVIDER_MIME_REJECTED",
      "GLB 必须包含网格且不能引用外部文件。",
    );
  return {
    kind: "model",
    format: "glb",
    meshes: gltf.meshes.length,
    materials: gltf.materials?.length ?? 0,
    animations: gltf.animations?.length ?? 0,
  };
}

class TripoRequestRejected extends ProjectError {}

export function isTripoDownloadHost(hostname: string): boolean {
  return (
    hostname === "tripo3d.ai" ||
    hostname.endsWith(".tripo3d.ai") ||
    hostname === "tripo-data.rg1.data.tripo3d.com" ||
    hostname === "openapi-dl.data.tripo3d.com"
  );
}

type TripoOptions = {
  fetch: typeof fetch;
  apiKey: string;
  model: string;
  prompt: string;
  parameters: Record<string, string | number | boolean>;
  signal: AbortSignal;
  operationId: string | null;
  submissionPending: boolean;
  image?: { bytes: Uint8Array; name: string; mime: string };
  submitting(): void;
  submitted(id: string): void;
  rejected?(): void;
  progress(value: number): void;
};

async function boundedBytes(
  response: Response,
  limit: number,
  allowError = false,
): Promise<Buffer> {
  if ((!response.ok && !allowError) || !response.body)
    throw new ProjectError(
      "ASSET_PROVIDER_DOWNLOAD_FAILED",
      `Tripo HTTP ${response.status}`,
    );
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const item = await reader.read();
      if (item.done) break;
      size += item.value.length;
      if (size > limit)
        throw new ProjectError(
          "ASSET_PROVIDER_CANDIDATE_TOO_LARGE",
          "Tripo 文件超过本地大小限制。",
        );
      chunks.push(item.value);
    }
  } finally {
    await reader.cancel();
  }
  return Buffer.concat(chunks);
}

export async function generateTripo(
  options: TripoOptions,
): Promise<{ bytes: Buffer; preview?: { bytes: Buffer; mime: string } }> {
  validateTripoParameters(options.parameters);
  const operation = options.parameters.operation;
  const selectedOperation =
    options.model === "v3.0-20260909"
      ? "rig"
      : options.model === "retarget-v3"
        ? "retarget"
        : options.model === "retopology-v3.0"
          ? "retopology"
          : undefined;
  if (operation !== selectedOperation)
    throw new ProjectError(
      "ASSET_JOB_PARAMETER_INVALID",
      "Tripo 后处理模型与操作不匹配。",
    );
  const signal = AbortSignal.any([
    options.signal,
    AbortSignal.timeout(30 * 60 * 1000),
  ]);
  const request = async (path: string, body?: object | FormData) => {
    const response = await options.fetch(
      `https://openapi.tripo3d.ai/v3${path}`,
      {
        method: body ? "POST" : "GET",
        redirect: "error",
        signal: AbortSignal.any([signal, AbortSignal.timeout(60000)]),
        headers: {
          Authorization: `Bearer ${options.apiKey}`,
          ...(body && !(body instanceof FormData)
            ? { "Content-Type": "application/json" }
            : {}),
        },
        body:
          body instanceof FormData
            ? body
            : body
              ? JSON.stringify(body)
              : undefined,
      },
    );
    // An explicit authentication rejection cannot have accepted a generation.
    // v3 currently uses code 2; classify the HTTP boundary before JSON parsing
    // so an empty/non-JSON 401 does not become an ambiguous paid submission.
    if (response.status === 401) {
      await response.body?.cancel().catch(() => undefined);
      throw new TripoRequestRejected(
        "ASSET_PROVIDER_CREDENTIAL_INVALID",
        "Tripo API Key 无效或已失效，请在凭据设置中更新。",
      );
    }
    const bytes = await boundedBytes(response, 1024 * 1024, true);
    const result = JSON.parse(bytes.toString("utf8"));
    if (response.status >= 400 && response.status < 500) {
      const failures: Record<number, [string, string]> = {
        1000: ["ASSET_PROVIDER_CREDENTIAL_INVALID", "Tripo API Key 无效。"],
        1001: ["ASSET_PROVIDER_CREDENTIAL_INVALID", "Tripo 请求未授权。"],
        2000: ["ASSET_PROVIDER_RATE_LIMIT", "Tripo 请求频率超限。"],
        2002: ["ASSET_JOB_PARAMETER_INVALID", "Tripo 不支持该请求参数。"],
        2003: ["ASSET_JOB_PARAMETER_INVALID", "Tripo 输入文件为空。"],
        2004: ["ASSET_JOB_PARAMETER_INVALID", "Tripo 不支持该文件类型。"],
        2008: ["ASSET_PROVIDER_SAFETY_REFUSAL", "Tripo 拒绝了该内容。"],
        2010: [
          "ASSET_PROVIDER_QUOTA",
          "Tripo 额度不足，请在 API 控制台补充额度（2010）。",
        ],
        2015: ["ASSET_PROVIDER_MODEL_UNSUPPORTED", "Tripo 模型版本已停用。"],
        2018: ["ASSET_JOB_PARAMETER_INVALID", "Tripo 输入模型过于复杂。"],
      };
      const failure = failures[result.code];
      if (failure) throw new TripoRequestRejected(...failure);
    }
    if (!response.ok || result.code !== 0 || !result.data)
      throw new ProjectError(
        "ASSET_PROVIDER_REQUEST_FAILED",
        `Tripo 返回错误码 ${Number(result.code)}`,
      );
    return result.data;
  };
  let id = options.operationId;
  if (!id) {
    if (options.submissionPending)
      throw new ProjectError(
        "ASSET_PROVIDER_TIMEOUT_AMBIGUOUS",
        "原提交结果未知，禁止自动重新生成。",
      );
    if (operation === "rig") {
      // This prerequisite is free. A restart before the paid POST can repeat it;
      // once the rig task ID exists, resume directly from that task.
      const check = await request("/animations/rig-check", {
        input: options.parameters.inputTaskId,
      });
      if (typeof check.task_id !== "string" || !taskId.test(check.task_id))
        throw new ProjectError(
          "ASSET_PROVIDER_RESPONSE_INVALID",
          "Tripo 骨骼检查未返回有效任务。",
        );
      for (;;) {
        const result = await request(
          `/tasks/${encodeURIComponent(check.task_id)}`,
        );
        if (result.status === "success") {
          if (
            result.output?.riggable !== true ||
            (result.output?.rig_type ?? result.output?.topology) !== "biped"
          )
            throw new ProjectError(
              "ASSET_PROVIDER_NOT_RIGGABLE",
              "Tripo 检查未确认模型可进行人形绑定。",
            );
          break;
        }
        if (
          !["queued", "running", "processing", "pending"].includes(
            result.status,
          )
        )
          throw new ProjectError(
            "ASSET_PROVIDER_TASK_FAILED",
            `Tripo 骨骼检查终止：${check.task_id}`,
          );
        await delay(3000, undefined, { signal });
      }
    }
    let input: string | undefined;
    if (options.image) {
      const form = new FormData();
      form.set(
        "file",
        new Blob([new Uint8Array(options.image.bytes)], {
          type: options.image.mime,
        }),
        options.image.name,
      );
      const uploaded = await request("/files", form);
      if (typeof uploaded.file_token !== "string")
        throw new ProjectError(
          "ASSET_PROVIDER_RESPONSE_INVALID",
          "Tripo 上传未返回 file_token。",
        );
      input = uploaded.file_token;
    }
    const {
      imagePath: _imagePath,
      imageSha256: _imageSha256,
      ...parameters
    } = options.parameters;
    options.submitting();
    try {
      const path =
        operation === "rig"
          ? "/animations/rig"
          : operation === "retarget"
            ? "/animations/retarget"
            : operation === "retopology"
              ? "/mesh/decimate"
              : `/generation/${input ? "image" : "text"}-to-model`;
      const body =
        operation === "rig"
          ? {
              input: parameters.inputTaskId,
              model: options.model,
              rig_type: parameters.rig_type,
              spec: parameters.spec,
              out_format: "glb",
            }
          : operation === "retarget"
            ? {
                input: parameters.inputTaskId,
                animations: String(parameters.animations).split(","),
                out_format: "glb",
                export_with_geometry: true,
                animate_in_place: parameters.animate_in_place,
              }
            : operation === "retopology"
              ? {
                  input: parameters.inputTaskId,
                  model: "v3.0",
                  face_limit: parameters.face_limit,
                  quad: parameters.quad,
                  smart_uv: parameters.smart_uv,
                  bake: parameters.bake,
                }
              : {
                  model: options.model,
                  ...parameters,
                  ...(input ? { input } : { prompt: options.prompt }),
                };
      const task = await request(path, body);
      if (
        typeof task.task_id !== "string" ||
        !/^[a-zA-Z0-9_-]{1,160}$/u.test(task.task_id)
      )
        throw new Error("Missing task id");
      id = task.task_id;
      options.submitted(id!);
    } catch (error) {
      if (error instanceof TripoRequestRejected) {
        options.rejected?.();
        throw error;
      }
      // A lost POST response is not evidence that no billable task was created.
      throw new ProjectError(
        "ASSET_PROVIDER_TIMEOUT_AMBIGUOUS",
        "Tripo 提交结果未知；请核对供应商任务后再处理，不能重复付费提交。",
      );
    }
  }
  for (;;) {
    const task = await request(`/tasks/${encodeURIComponent(id!)}`);
    if (task.status === "success") {
      const url = new URL(task.output?.model_url);
      if (
        url.protocol !== "https:" ||
        url.username ||
        url.password ||
        url.port ||
        !isTripoDownloadHost(url.hostname)
      )
        throw new ProjectError(
          "ASSET_PROVIDER_URL_REJECTED",
          "Tripo 模型下载地址不在允许范围内。",
        );
      const response = await options.fetch(url, { redirect: "error", signal });
      const bytes = await boundedBytes(response, 32 * 1024 * 1024);
      inspectGlb(bytes);
      let preview: { bytes: Buffer; mime: string } | undefined;
      if (typeof task.output?.rendered_image_url === "string") {
        const previewUrl = new URL(task.output.rendered_image_url);
        if (
          previewUrl.protocol === "https:" &&
          !previewUrl.username &&
          !previewUrl.password &&
          !previewUrl.port &&
          isTripoDownloadHost(previewUrl.hostname)
        ) {
          const response = await options.fetch(previewUrl, {
            redirect: "error",
            signal,
          });
          const data = await boundedBytes(response, 8 * 1024 * 1024);
          if (
            data
              .subarray(0, 8)
              .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
          )
            preview = { bytes: data, mime: "image/png" };
          else if (data[0] === 255 && data[1] === 216 && data[2] === 255)
            preview = { bytes: data, mime: "image/jpeg" };
          else if (
            data.length >= 12 &&
            data.toString("ascii", 0, 4) === "RIFF" &&
            data.toString("ascii", 8, 12) === "WEBP"
          )
            preview = { bytes: data, mime: "image/webp" };
        }
      }
      return { bytes, preview };
    }
    if (
      ["failed", "cancelled", "canceled", "expired", "banned"].includes(
        task.status,
      )
    )
      throw new ProjectError(
        "ASSET_PROVIDER_TASK_FAILED",
        `Tripo 任务终止：${task.status}；原任务 ${id}`,
      );
    if (!["queued", "running", "processing", "pending"].includes(task.status))
      throw new ProjectError(
        "ASSET_PROVIDER_RESPONSE_INVALID",
        "Tripo 返回未知任务状态。",
      );
    options.progress(
      Math.min(0.99, Math.max(0, Number(task.progress) / 100 || 0)),
    );
    await delay(3000, undefined, { signal });
  }
}
