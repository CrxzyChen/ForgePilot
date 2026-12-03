import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import { ProjectError } from '../contracts/project.ts';

const hash = (text: string) => createHash('sha256').update(text).digest('hex');
const MAX_BYTES = 256 * 1024;

export function installedModelKnowledgeTemplates(): string {
  const root = ['../../templates', '../../../templates']
    .map((path) => resolve(import.meta.dirname, path))
    .find((path) => existsSync(join(path, '3d/template.json')));
  if (!root)
    throw new ProjectError(
      'MODEL_KNOWLEDGE_TEMPLATES_MISSING',
      '安装包缺少建模知识模板。',
    );
  return root;
}

/** Trusted template paths only; the caller must not accept a template root from MCP input. */
const SOURCES = [
  {
    source: '3d/AGENTS.fragment.md',
    destination: 'models/AGENTS.md',
  },
  ...[
    'author-static-model',
    'edit-imported-model',
    'model-art-direction',
    'refine-static-assets',
  ].map((name) => ({
    source: `3d/files/.agents/skills/${name}/SKILL.md`,
    destination: `.agents/skills/${name}/SKILL.md`,
  })),
  ...[
    'author-static-model/references/geometry.md',
    'author-static-model/references/materials.md',
    'author-static-model/references/water.md',
    'author-static-model/references/landscape.md',
    'author-static-model/references/observation.md',
    'author-static-model/references/resources.md',
    'edit-imported-model/references/editing.md',
    'edit-imported-model/references/resources.md',
  ].map((path) => ({
    source: `3d/files/.agents/skills/${path}`,
    destination: `.agents/skills/${path}`,
  })),
  {
    source:
      '3d/files/.agents/skills/model-art-direction/references/STYLE_GUIDE.md',
    destination: '.agents/skills/model-art-direction/references/STYLE_GUIDE.md',
  },
  {
    source: 'base/files/.agents/skills/author-prefab-resource/SKILL.md',
    destination: '.agents/skills/author-prefab-resource/SKILL.md',
  },
];

function readBounded(root: string, path: string): string {
  assertModelTransactionPaths(root, [path]);
  const target = join(root, path);
  const stat = statSync(target);
  if (!stat.isFile() || stat.size > MAX_BYTES)
    throw new ProjectError(
      'MODEL_KNOWLEDGE_FILE_INVALID',
      `知识文件不是有界普通文件：${path}`,
    );
  const bytes = readFileSync(target);
  if (bytes.length > MAX_BYTES || bytes.includes(0))
    throw new ProjectError(
      'MODEL_KNOWLEDGE_FILE_INVALID',
      `知识文件不是有界文本：${path}`,
    );
  const text = bytes.toString('utf8');
  if (!Buffer.from(text).equals(bytes))
    throw new ProjectError(
      'MODEL_KNOWLEDGE_FILE_INVALID',
      `知识文件不是 UTF-8：${path}`,
    );
  return text;
}

/** Read-only candidate. Existing instructions are never overwritten or silently renamed. */
export function planModelKnowledgeUpgrade(
  projectRoot: string,
  templateRoot: string,
) {
  const files = SOURCES.map(({ source, destination: path }) => {
    const content = readBounded(templateRoot, source);
    assertModelTransactionPaths(projectRoot, [path]);
    const previous = existsSync(join(projectRoot, path))
      ? readBounded(projectRoot, path)
      : null;
    const status =
      previous === null
        ? 'missing'
        : previous === content
          ? 'current'
          : 'conflict';
    return {
      path,
      status,
      beforeHash: previous === null ? null : hash(previous),
      candidateHash: hash(content),
      candidateContent: content,
    };
  });
  // Bind root instructions even though this migration never edits them.
  assertModelTransactionPaths(projectRoot, ['AGENTS.md']);
  const rootInstructions = existsSync(join(projectRoot, 'AGENTS.md'))
    ? hash(readBounded(projectRoot, 'AGENTS.md'))
    : null;
  const revision = hash(
    JSON.stringify({
      version: 'forgepilot-model-knowledge-1',
      rootInstructions,
      files: files.map(({ path, status, beforeHash, candidateHash }) => ({
        path,
        status,
        beforeHash,
        candidateHash,
      })),
    }),
  );
  return {
    version: 'forgepilot-model-knowledge-1',
    revision,
    rootInstructionsHash: rootInstructions,
    files,
    conflicts: files
      .filter((file) => file.status === 'conflict')
      .map((file) => file.path),
    changed: false,
    application: 'requires-shared-changeset' as const,
  };
}
