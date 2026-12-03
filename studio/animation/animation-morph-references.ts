import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { scanAnimationReferences } from './animation-reference-scan.ts';
import { parseSceneAnimationMorphBinding } from '../resource-validation/animation-morph-retarget-binding.ts';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';

const morphPath = /^animations\/morphs\/[a-z0-9][a-z0-9_-]*\.morph\.json$/;
type State = {
  path: string;
  content: string | null;
  encoding?: 'utf8' | 'base64';
};
const bytes = (state: State) =>
  state.content === null
    ? null
    : Buffer.from(state.content, state.encoding ?? 'utf8');
/** Check final transaction candidates, including inverse transactions. Morph
 * target IDs are scoped by resource path, not treated as globally unique. */
export function animationMorphRemovalReports(
  root: string,
  before: readonly State[],
  after: readonly State[],
) {
  // Windows aliases must not evade the semantic resource-path guard. Validate
  // both sides, including creation and history operations, before any write.
  for (const state of [...before, ...after]) {
    const canonical = posix
      .normalize(state.path.replaceAll('\\', '/'))
      .split('/')
      .map((segment) => segment.replace(/[. ]+$/u, ''))
      .join('/')
      .toLowerCase();
    if (!morphPath.test(canonical)) continue;
    assertModelTransactionPaths(root, [state.path]);
    if (state.path !== canonical)
      throw Error(
        `ANIMATION_MORPH_PATH_UNSAFE: noncanonical resource path ${state.path}`,
      );
  }
  const candidates = new Map(after.map((s) => [s.path, bytes(s)]));
  const reports = [];
  for (const state of before) {
    if (
      !morphPath.test(state.path) ||
      state.content === null ||
      !candidates.has(state.path)
    )
      continue;
    const prior = JSON.parse(bytes(state)!.toString('utf8')) as {
      id: string;
      targets: { id: string }[];
    };
    const candidate = candidates.get(state.path)!;
    const next =
      candidate === null
        ? null
        : (JSON.parse(candidate.toString('utf8')) as {
            targets: { id: string }[];
          });
    if (!Array.isArray(prior.targets) || (next && !Array.isArray(next.targets)))
      throw Error(
        'ANIMATION_MORPH_REFERENCE: invalid resource target inventory',
      );
    const retained = new Set(next?.targets.map((t) => t.id) ?? []);
    const removed = prior.targets
      .map((t) => t.id)
      .filter((id) => !retained.has(id));
    if (next && !removed.length) continue;
    const report = scanAnimationReferences(
      root,
      [state.path, prior.id],
      [state.path],
      candidates,
    );
    const nextHash = candidate
      ? createHash('sha256').update(candidate).digest('hex')
      : null;
    const readFinal = (path: string) =>
      candidates.has(path)
        ? candidates.get(path)
        : readFileSync(join(root, path));
    // A portable profile pins the resource identity. Relocation preserves that
    // identity only when the final overlay still contains its exact resource.
    // Path references remain independently checked below, including donor paths.
    const relocated =
      candidate === null &&
      report.complete &&
      report.references.some((reference) => {
        if (
          reference.id !== prior.id ||
          reference.pointer !== '/id' ||
          !morphPath.test(reference.path)
        )
          return false;
        try {
          return readFinal(reference.path)?.equals(bytes(state)!) === true;
        } catch {
          return false;
        }
      });
    const unresolved = report.references.filter((reference) => {
      if (reference.id === prior.id) {
        // Portable retarget profiles reference resource identities, not file
        // locations. Removing a mapped target requires profile migration too.
        if (!reference.path.endsWith('.morph-retarget.json')) return false;
        if (candidate === null) return !relocated;
        try {
          const content = candidates.has(reference.path)
            ? candidates.get(reference.path)
            : readFileSync(join(root, reference.path));
          if (!content) return false;
          const profile = JSON.parse(content.toString('utf8')) as {
            sourceMorphId: string;
            targetMorphId: string;
            mapping: { sourceTargetId: string; targetTargetId: string }[];
          };
          return profile.mapping.some(
            (entry) =>
              (profile.sourceMorphId === prior.id &&
                removed.includes(entry.sourceTargetId)) ||
              (profile.targetMorphId === prior.id &&
                removed.includes(entry.targetTargetId)),
          );
        } catch {
          return true;
        }
      }
      if (candidate === null || !reference.pointer.endsWith('/morphPath'))
        return true;
      try {
        const content = candidates.has(reference.path)
          ? candidates.get(reference.path)
          : readFileSync(join(root, reference.path));
        if (!content) return false;
        let binding: unknown = JSON.parse(content.toString('utf8'));
        const donor = reference.pointer.endsWith('/retarget/morphPath');
        for (const token of reference.pointer
          .split('/')
          .slice(1, donor ? -2 : -1))
          binding = (binding as Record<string, unknown>)[
            token.replaceAll('~1', '/').replaceAll('~0', '~')
          ];
        const parsed = parseSceneAnimationMorphBinding(binding);
        if (donor)
          return (
            parsed.schemaVersion !== '1.1.0' ||
            parsed.retarget.morphHash !== nextHash
          );
        return (
          parsed.morphHash !== nextHash ||
          Object.keys(parsed.weights).some((id) => !retained.has(id))
        );
      } catch {
        return true;
      }
    });
    reports.push({
      path: state.path,
      removedTargetIds: removed,
      deleted: candidate === null,
      ...report,
      references: unresolved,
    });
  }
  return reports;
}
