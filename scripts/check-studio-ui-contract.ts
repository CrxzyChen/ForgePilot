import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { generationToolAdapterReady } from '../studio/electron/renderer/generation-tool-readiness.ts';
import { generationTools } from '../studio/electron/renderer/features/settings/index.ts';

const repository = resolve(process.cwd());
const read = (path: string) => readFileSync(resolve(repository, path), 'utf8');

const css = read('studio/electron/renderer/styles.css');
const tokenDocument = JSON.parse(
  read('studio/electron/renderer/studio-ui.tokens.json'),
) as {
  schemaVersion: string;
  id: string;
  name: string;
  scope: string;
  colors: Record<string, string>;
  typography: {
    productFont: string;
    compactControlMinPx: number;
    compactControlMaxPx: number;
  };
  geometry: {
    titlebarHeightPx: number;
    activityBarWidthPx: number;
    splitterHitTargetPx: number;
  };
  policy: {
    darkOnly: boolean;
    nativeControlAppearance: boolean;
    gameUiIsProjectSpecific: boolean;
  };
};
const agentContract = read('AGENTS.md');
const designSystem = read('docs/design/STUDIO-UI-SYSTEM.md');
const skill = read('.agents/skills/maintain-studio-ui/SKILL.md');
const qualityGate = read('studio/electron/main.ts');
const workbench = read('studio/electron/renderer/Workbench.tsx');
const settingsSession = read(
  'studio/electron/renderer/features/settings/settings-session.ts',
);
assert(workbench.includes('useSettingsSession()'));
const settingsPanel = read(
  'studio/electron/renderer/features/settings/SettingsPanel.tsx',
);
const assetPanel = read(
  'studio/electron/renderer/features/asset-jobs/AssetJobsPanel.tsx',
);
assert(workbench.includes('createSettingsToolPanels('));
assert(
  read(
    'studio/electron/renderer/features/settings/settings-tool-panels.ts',
  ).includes('createElement(SettingsPanel, props)'),
);
assert(workbench.includes('<AssetJobsPanel'));
assert(settingsPanel.includes('generationTools.map('));
const copilot = read(
  'studio/electron/renderer/features/copilot/CopilotPanel.tsx',
);
assert(workbench.includes('<CopilotPanel'));
assert(
  /<DevelopmentPermissionControls\s+key=\{`composer:[^]*?variant="composer"/u.test(
    read('studio/electron/renderer/CopilotComposerToolbar.tsx'),
  ),
  'The composer must expose the shared project permission selector without a Goal',
);
assert(copilot.includes('data-goal-authorization-status'));
assert(copilot.includes('data-development-permission-details'));
assert(!workbench.includes('引用当前文件'));
assert(
  copilot.indexOf('<CopilotComposerToolbar') >
    copilot.indexOf('<CopilotAttachments'),
);

assert(!workbench.includes('authorizeGoalChanges('));
assert(!workbench.includes("updateSetting('approvalPolicy'"));
assert(
  copilot.includes('data-copilot-connection-error'),
  'Copilot connection failures must be visible next to the composer',
);
assert(
  copilot.includes('activityText(codex.error)'),
  'Connection diagnostics must use the bounded redacted projection',
);
const brandSvg = read('assets/brand/forgepilot-icon.svg');
assert.equal(read('public/favicon.svg'), brandSvg);
assert.equal(
  read('studio/electron/renderer/public/brand/forgepilot-icon.svg'),
  brandSvg,
);
assert(brandSvg.includes('#49cddd') && brandSvg.includes('#090b10'));
for (const file of ['App.tsx', 'Workbench.tsx']) {
  const component = read(`studio/electron/renderer/${file}`);
  assert(component.includes('src="./brand/forgepilot-icon.svg"'));
  assert(!component.includes('>AG</span>'));
}
assert(/brandIcon\.loaded\s*&&\s*brandIcon\.width === 22/u.test(qualityGate));
const rendererHtml = read('studio/electron/renderer/index.html');
if (rendererHtml.includes('name="studio-local-media-policy" content="2"')) {
  const mediaPolicy = JSON.parse(read('docs/design/STUDIO-LOCAL-MEDIA-POLICY-v2.json')) as {identity:string;directives:Record<string,string[]>};
  assert.equal(mediaPolicy.identity,'studio-local-media-policy/2');
  const sourcePolicy=rendererHtml.match(/http-equiv="Content-Security-Policy"\s+content="([^"]+)"/u)?.[1];
  assert(sourcePolicy,'Renderer must declare its enforced CSP');
  const actual=Object.fromEntries(sourcePolicy.split(';').map(item=>item.trim().split(/\s+/u)).filter(item=>item[0]).map(([key,...values])=>[key,values]));
  for(const [directive,values] of Object.entries(mediaPolicy.directives))assert.deepEqual(actual[directive],values,directive);
} else {
// Preserve the original v1 assertion for renderers declaring that policy.
assert(
  rendererHtml.includes("media-src 'self' data:;"),
  'Reviewed local audio previews must be playable',
);
}
assert(
  rendererHtml.includes("connect-src 'none';"),
  'Preview playback must not enable renderer networking',
);
assert(
  !/media-src[^;]*(?:https?:|\*)/u.test(rendererHtml),
  'Remote media stays blocked',
);

const expectedTokens = {
  '--bg': '#090b10',
  '--surface': '#0d1118',
  '--surface-2': '#111721',
  '--surface-3': '#151c27',
  '--line': 'rgba(255, 255, 255, 0.075)',
  '--line-strong': 'rgba(255, 255, 255, 0.13)',
  '--text': '#c9d1d9',
  '--muted': '#728091',
  '--faint': '#465361',
  '--accent': '#49cddd',
  '--accent-soft': 'rgba(73, 205, 221, 0.1)',
  '--green': '#64d98b',
  '--warning': '#e7b85d',
  '--danger': '#f0737e',
} as const;

assert.equal(tokenDocument.schemaVersion, '1.0.0');
assert.equal(tokenDocument.id, 'studio-ui:midnight-workshop');
assert.equal(tokenDocument.name, 'Midnight Workshop');
assert.equal(tokenDocument.scope, 'studio-shell');
assert.deepEqual(tokenDocument.colors, expectedTokens);
assert.equal(tokenDocument.typography.compactControlMinPx, 9);
assert.equal(tokenDocument.typography.compactControlMaxPx, 10);
assert.equal(tokenDocument.geometry.titlebarHeightPx, 38);
assert.equal(tokenDocument.geometry.activityBarWidthPx, 44);
assert.equal(tokenDocument.geometry.splitterHitTargetPx, 8);
assert.deepEqual(tokenDocument.policy, {
  darkOnly: true,
  nativeControlAppearance: false,
  gameUiIsProjectSpecific: true,
});

for (const [token, value] of Object.entries(tokenDocument.colors)) {
  assert(
    css.includes(`${token}: ${value};`),
    `Midnight Workshop token drifted: ${token} must remain ${value}`,
  );
}

for (const selector of [
  '.studio-titlebar',
  '.workbench-titlebar',
  '.activity-bar',
  '.left-dock',
  '.document-area',
  '.right-dock',
  '.bottom-dock',
  '.right-switcher',
  '.main-menu-popup',
  '.source-control-tool',
  '.copilot-content',
]) {
  assert(
    css.includes(selector),
    `Missing canonical Studio surface: ${selector}`,
  );
}

assert(css.includes('color-scheme: dark;'), 'Studio must remain dark-first');
assert(
  /font-family:\s*Inter,\s*["']Segoe UI["'],\s*sans-serif;/u.test(css),
  'Studio product typography drifted',
);
assert(
  css.includes('transform: translateX(-50%);'),
  'Right splitter axis must remain centered on the dock boundary',
);
assert(
  !/background(?:-color)?\s*:\s*(?:white|#fff(?:fff)?)\s*;/iu.test(css),
  'Studio CSS contains a prohibited light application surface',
);
assert(
  agentContract.includes('.agents/skills/maintain-studio-ui/SKILL.md') &&
    agentContract.includes('docs/design/STUDIO-UI-SYSTEM.md'),
  'Root AGENTS.md must route Studio UI work through the design contract',
);
assert(
  designSystem.includes('Midnight Workshop') &&
    designSystem.includes('npm run check:p15:quality'),
  'Design-system authority or real-renderer gate is missing',
);
assert(
  !skill.includes('[TODO'),
  'Studio UI Skill still contains scaffold TODOs',
);
assert(
  skill.includes('Do not use this skill to impose') &&
    skill.includes('npm run check:studio-ui-contract'),
  'Studio UI Skill must preserve the game-UI boundary and executable gate',
);
assert(
  qualityGate.includes('controlSurfacePresentation') &&
    qualityGate.includes('rightPanelDividerContained'),
  'P15 must retain real-renderer style and geometry assertions',
);
assert(
  settingsPanel.includes('credential-provider-fields') &&
    settingsPanel.includes('generation-tool-row'),
  'AI Tools must expose provider-specific credential forms and generation routes',
);
for (const capability of [
  '图片生成',
  '视频生成',
  '音乐生成',
  '语音识别',
  '语音生成',
]) {
  assert(
    generationTools.some((tool) => tool.label === capability),
    `AI Tools is missing the ${capability} capability row`,
  );
}
assert(
  settingsPanel.includes('generation-tool-provider') &&
    settingsPanel.includes('generation-tool-credential') &&
    settingsPanel.includes('generation-tool-model') &&
    settingsPanel.includes('刷新模型'),
  'Generation tools must independently select provider, credential, and provider-discovered model',
);
assert(
  settingsPanel.includes('来源：供应商接口') &&
    settingsPanel.includes('手动模型 ID') &&
    settingsPanel.includes('data-model-source={modelSource}'),
  'Remote model controls must expose whether the visible choice came from the provider API or manual input',
);
assert(
  !settingsPanel.includes('list={dataListId}') &&
    !settingsPanel.includes('id="asset-generation-models"'),
  'Provider API models must use an explicit select and must not be mixed with manual IDs through a datalist',
);
assert(
  settingsSession.includes('credentials.discoverModels') &&
    workbench.includes('settingsSession.discoverModels') &&
    settingsPanel.includes('credential.provider === providerId'),
  'Generation models must be discovered through a matching provider credential',
);
assert(
  assetPanel.includes('job.progress.message') &&
    assetPanel.includes('job.idempotencyKey') &&
    assetPanel.includes('.reconcile(job.id,') &&
    css.includes('.asset-job-card progress'),
  'Media jobs must expose durable progress, idempotency, ambiguous-timeout reconciliation, and themed progress UI',
);
assert(
  copilot.includes('copilot-completion-run') &&
    copilot.includes('completionRun.budget.committed') &&
    copilot.includes('completionRun.checkpoint.sequence') &&
    css.includes('.copilot-completion-run'),
  'Copilot Goal cards must expose durable recovery status, budget, and checkpoint identity in the approved shell grammar',
);
assert(
  !workbench.includes('provider-connection-card'),
  'Provider connection settings must not be duplicated outside credential management',
);
assert.equal(
  generationToolAdapterReady({
    toolId: 'image',
    providerId: 'openai',
    modelId: 'chatgpt-image-latest',
    hasStaticModelKind: false,
  }),
  true,
  'Provider-discovered OpenAI image models must report their real executable adapter',
);
assert.equal(
  generationToolAdapterReady({
    toolId: 'speechGeneration',
    providerId: 'aliyun-bailian',
    modelId: 'qwen-audio-3.0-tts-flash',
    hasStaticModelKind: false,
  }),
  true,
);
assert.equal(
  generationToolAdapterReady({
    toolId: 'video',
    providerId: 'aliyun-bailian',
    modelId: 'emoji-v1',
    hasStaticModelKind: false,
  }),
  false,
  'Route-only capabilities must not claim an execution adapter',
);

console.log(
  JSON.stringify(
    {
      gate: 'Studio UI design contract',
      designLanguage: 'Midnight Workshop',
      tokenSchemaVersion: tokenDocument.schemaVersion,
      tokens: Object.keys(tokenDocument.colors).length,
      canonicalSurfaces: 11,
      darkOnly: true,
      gameUiIsProjectSpecific: true,
      realRendererGate: 'check:p15:quality',
      result: 'passed',
    },
    null,
    2,
  ),
);

assert(copilot.includes('CopilotApprovalQueue'));
assert(!workbench.includes('交给 Copilot 应用'));
assert(!workbench.includes('requestCopilotApply'));
assert(!workbench.includes("runChangeSetAction(change, 'apply')"));
assert(!workbench.includes('codex.pendingApprovals.map'));
assert(
  /\{approvalQueue\}\s*<div className="copilot-composer">/.test(copilot),
  'Pending reviews stay immediately above the composer',
);
