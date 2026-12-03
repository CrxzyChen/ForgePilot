import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import { fail, safeRead } from './files.ts';
import { animationTextResourceBudget } from '../animation/animation-text-resource-budget.ts';

/** Protect external authored references when an immutable version drops a dependency.
 * Reads join the ChangeSet baseline, so edits after preview invalidate approval. */
export function guardRemovedAssetReferences(
  root: string,
  removed: string[],
  owned: Set<string>,
  guard: (path: string) => Buffer | null,
  candidate: ReadonlyMap<string, Buffer | null> = new Map(),
) {
  if (!removed.length) return;
  let entries = 0,
    total = 0;
  const inspected = new Set<string>();
  const inspect = (path: string, exists = true) => {
    if (inspected.has(path)) return;
    inspected.add(path);
    if (owned.has(path)) return;
    const maximum =
      path.startsWith('scenes/') && path.endsWith('.json')
        ? 64 * 1024 * 1024
        : path.startsWith('effects/') && path.endsWith('.effect.json')
          ? 256 * 1024
          : (path.startsWith('animations/') &&
                path.endsWith('.animation.json')) ||
              (path.startsWith('models/') && path.endsWith('.model.json'))
            ? animationTextResourceBudget(path)
            : 2 * 1024 * 1024;
    const original = exists ? safeRead(root, path, maximum) : null;
    const bytes = candidate.has(path) ? candidate.get(path)! : original;
    const guardOriginal = () => {
      const guarded = guard(path);
      if (
        (original === null) !== (guarded === null) ||
        (original !== null && guarded !== null && !guarded.equals(original))
      )
        fail(
          '依赖引用文件在检查期间发生变化：' + path,
          'ASSET_LIBRARY_REFERENCE_CONFLICT',
        );
    };
    if (bytes === null) {
      guardOriginal();
      return;
    }
    if (bytes.length > maximum) fail('候选依赖引用文件超过预算：' + path);
    total += bytes.length;
    if (total > 64 * 1024 * 1024) fail('依赖引用检查超过预算，未删除资源。');
    const text = bytes.toString('utf8');
    let referenced = removed.some((value) => text.includes(value));
    if (path.endsWith('.json')) {
      let value: unknown;
      try {
        value = JSON.parse(text);
      } catch {
        return fail('依赖引用文件损坏，未删除资源：' + path);
      }
      const pending = [{ value, depth: 0 }];
      let nodes = 0;
      while (pending.length) {
        const item = pending.pop()!;
        if (++nodes > 1_000_000 || item.depth > 64)
          fail('依赖引用 JSON 检查超过预算，未删除资源。');
        if (typeof item.value === 'string') {
          if (removed.includes(item.value)) referenced = true;
        } else if (item.value && typeof item.value === 'object') {
          for (const child of Object.values(item.value))
            if (
              typeof child === 'string' ||
              (child !== null && typeof child === 'object')
            ) {
              if (pending.length + nodes >= 1_000_000)
                fail('依赖引用 JSON 检查超过预算，未删除资源。');
              pending.push({ value: child, depth: item.depth + 1 });
            }
        }
      }
    }
    if (referenced)
      fail(
        '被移除的素材依赖仍被项目引用：' + path,
        'ASSET_LIBRARY_REFERENCE_CONFLICT',
      );
    // Preserve ordinary corruption/reference error precedence. Only admitted
    // candidate bytes enter a plan, whose guard still pins the original bytes.
    guardOriginal();
  };
  const walk = (path: string, depth: number) => {
    assertModelTransactionPaths(root, [path]);
    if (!existsSync(join(root, path))) return;
    if (depth > 32) fail('依赖目录深度超过预算。');
    for (const entry of readdirSync(join(root, path), {
      withFileTypes: true,
    })) {
      if (++entries > 8192) fail('依赖目录条目超过预算。');
      const child = path + '/' + entry.name;
      assertModelTransactionPaths(root, [child]);
      if (entry.isDirectory()) walk(child, depth + 1);
      else if (/\.(json|ts|js|wgsl)$/.test(entry.name)) inspect(child);
    }
  };
  for (const path of [
    'models',
    'animations',
    'effects',
    'assets/materials',
    'scenes',
    'prefabs',
    'scripts',
  ])
    walk(path, 0);
  // New authored candidates must be inspected as well; selected files are never
  // exempted merely because this transaction changes them.
  for (const path of candidate.keys()) {
    if (
      inspected.has(path) ||
      !/^(models|animations|effects|scenes|prefabs|scripts|assets\/materials)\//.test(
        path,
      ) ||
      !/\.(json|ts|js|wgsl)$/.test(path)
    )
      continue;
    if (++entries > 8192) fail('依赖目录条目超过预算。');
    assertModelTransactionPaths(root, [path]);
    inspect(path, existsSync(join(root, path)));
  }
}
