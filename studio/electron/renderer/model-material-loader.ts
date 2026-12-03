import { parseModelRecipe } from '../../model/model-recipe.ts';
import { parseMaterialSource } from '../../model/material-source.ts';

/** Resolve a bounded, verified snapshot; this reader never writes project files. */
export async function loadModelMaterials(
  source: string | string[],
  assets: Record<string, unknown>[],
  read: (path: string) => Promise<string>,
  signal: AbortSignal,
  extraIds: string[] = [],
) {
  const sources = new Map<string, string>();
  let total = 0;
  const check = () => {
    if (signal.aborted) throw new Error('材质加载已取消。');
  };
  const ids = [
    ...new Set([
      ...(Array.isArray(source) ? source : [source]).flatMap((text) =>
        parseModelRecipe(text).materials.flatMap((m) =>
          m.sourceMaterialId ? [m.sourceMaterialId] : [],
        ),
      ),
      ...extraIds,
    ]),
  ];
  for (const id of ids) {
    check();
    const rows = assets.filter((a) => a.id === id),
      a = rows[0];
    if (
      rows.length !== 1 ||
      a.kind !== 'material' ||
      a.status !== 'ready' ||
      a.mime !== 'application/json' ||
      typeof a.path !== 'string' ||
      !/^assets\/materials\/(?!.*(?:^|\/)\.\.?\/)[^\\]+\.material\.json$/u.test(
        a.path,
      ) ||
      typeof a.bytes !== 'number' ||
      a.bytes > 1_000_000
    )
      throw new Error(`材质 ${id} 未注册或不可用。`);
    const text = await read(a.path);
    check();
    const bytes = new TextEncoder().encode(text);
    total += bytes.length;
    if (bytes.length !== a.bytes || total > 16_000_000)
      throw new Error('材质大小不一致或超过预算。');
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    check();
    if (
      [...digest].map((v) => v.toString(16).padStart(2, '0')).join('') !==
      a.sha256
    )
      throw new Error(`材质 ${id} 已变化，请刷新资源清单。`);
    if (parseMaterialSource(text).materialId !== id)
      throw new Error('材质标识不一致。');
    sources.set(id, text);
  }
  return sources;
}
