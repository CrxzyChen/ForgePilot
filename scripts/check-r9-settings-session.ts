import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { SettingsSession } from '../studio/electron/renderer/features/settings/index.ts';
import type { StudioDesktopApi } from '../studio/electron/contracts.ts';
import type { StudioSettingsScope, StudioSettingsSnapshot } from '../studio/settings/studio-settings-service.ts';
import type { ProviderModelCatalog } from '../studio/settings/provider-model-catalog-service.ts';
import type { CredentialSummary } from '../studio/settings/credential-vault-service.ts';

const ok = <T>(value: T) => ({ ok: true as const, value });
const settings = (
  scope: StudioSettingsScope,
  values = {},
): StudioSettingsSnapshot => ({
  schemaVersion: '1.0.0',
  scope,
  storage: scope === 'project' ? 'versioned-project' : 'global-user',
  values,
});
const credential: CredentialSummary = {
  id: 'one',
  provider: 'local',
  label: 'test',
  configuration: {},
  configuredSecretFields: ['secret'],
  createdAt: '',
  updatedAt: '',
};
const catalog = (id: string): ProviderModelCatalog => ({
  providerId: 'local',
  credentialId: 'one',
  source: 'provider-api',
  fetchedAt: '',
  models: [{ id, label: id, author: '', capabilities: ['image'] }],
});
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
function fixture() {
  const saved: Parameters<
    StudioDesktopApi['settings']['credentials']['set']
  >[0][] = [];
  const ports: StudioDesktopApi['settings'] = {
    get: async (scope) => ok(settings(scope)),
    update: async (scope, patch) => ok(settings(scope, patch)),
    reset: async (scope) => ok(settings(scope, { reset: true })),
    credentials: {
      providers: async () =>
        ok([
          {
            id: 'local',
            label: 'Local',
            description: '',
            fields: [
              {
                id: 'secret',
                label: 'Secret',
                kind: 'password',
                secret: true,
                required: true,
              },
              {
                id: 'endpoint',
                label: 'Endpoint',
                kind: 'url',
                secret: false,
                required: false,
              },
            ],
          },
        ]),
      list: async () => ok([credential]),
      set: async (input) => {
        saved.push(input);
        return ok(credential);
      },
      remove: async () => ok(true),
      discoverModels: async () => ok(catalog('model')),
    },
  };
  const session = new SettingsSession(ports);
  const disconnect = session.connect();
  return { ports, session, disconnect, saved };
}
{
  const f = fixture();
  const old = deferred<ReturnType<typeof ok<StudioSettingsSnapshot>>>();
  f.ports.get = async (scope) =>
    scope === 'studio' ? old.promise : ok(settings(scope, { marker: scope }));
  const pending = f.session.load('studio');
  f.session.setScope('agent');
  await f.session.load('agent');
  old.resolve(ok(settings('studio', { autosave: 'focus' })));
  await pending;
  assert.equal(f.session.getSnapshot().settings?.scope, 'agent');
  assert.equal(f.session.getSnapshot().studioPreferences.autosave, 'focus');
  const snapshot = f.session.getSnapshot();
  f.session.setScope('agent');
  assert.equal(
    f.session.getSnapshot(),
    snapshot,
    'Re-selecting the same scope must retain its loaded data',
  );
  f.disconnect();
}
{
  const f = fixture();
  const old = deferred<ReturnType<typeof ok<StudioSettingsSnapshot>>>();
  f.ports.get = () => old.promise;
  const read = f.session.load('studio');
  await f.session.update('studio', { autosave: 'delay' });
  old.resolve(ok(settings('studio', { autosave: 'off' })));
  await read;
  assert.equal(f.session.getSnapshot().studioPreferences.autosave, 'delay');
  await f.session.reset('studio');
  assert.equal(f.session.getSnapshot().studioPreferences.reset, true);
  assert.equal(f.session.getSnapshot().settings?.values.reset, true);
  f.disconnect();
}
{
  const f = fixture();
  const old = deferred<ReturnType<typeof ok<StudioSettingsSnapshot>>>();
  f.ports.get = () => old.promise;
  const read = f.session.load('agent');
  f.session.setCredentialDraft({
    provider: 'local',
    label: 'private',
    fields: { secret: 'fixture-only' },
  });
  f.disconnect();
  const reconnect = f.session.connect();
  const snapshot = f.session.getSnapshot();
  old.resolve(ok(settings('agent', { defaultMode: 'goal' })));
  assert.equal(await read, undefined);
  assert.equal(f.session.getSnapshot(), snapshot);
  assert.deepEqual(snapshot.credentialDraft.fields, {});
  f.disconnect();
  f.session.setScope('project');
  assert.equal(f.session.getSnapshot().settingsScope, 'project');
  reconnect();
}
{
  const f = fixture();
  const first = deferred<ReturnType<typeof ok<ProviderModelCatalog>>>();
  let calls = 0;
  f.ports.credentials.discoverModels = async () =>
    ++calls === 1 ? first.promise : ok(catalog('new'));
  f.session.setAssetRoutes({
    image: { providerId: 'local', credentialRef: 'one', modelId: '' },
  });
  const old = f.session.discoverModels('local', 'one');
  await f.session.discoverModels('local', 'one', true);
  first.resolve(ok(catalog('old')));
  await old;
  assert.equal(f.session.getSnapshot().modelCatalogs.one.models[0].id, 'new');
  assert.equal(f.session.getSnapshot().assetRoutes.image?.modelId, 'new');
  assert.deepEqual(f.session.getSnapshot().modelCatalogLoading, []);
  f.session.setAssetRoutes({
    image: { providerId: 'local', credentialRef: 'one', modelId: '' },
  });
  f.session.setManualGenerationModels({ image: true });
  await f.session.discoverModels('local', 'one');
  assert.equal(f.session.getSnapshot().assetRoutes.image?.modelId, '');
  f.disconnect();
}
{
  const f = fixture();
  await f.session.refreshCredentials();
  const done = deferred<ReturnType<typeof ok<CredentialSummary>>>();
  f.ports.credentials.set = (input) => {
    f.saved.push(input);
    return done.promise;
  };
  f.session.setCredentialDraft({
    provider: 'local',
    label: 'submitted',
    fields: { secret: 'fixture-only', endpoint: 'local-only' },
  });
  const saving = f.session.saveCredential();
  f.session.setCredentialDraft({
    provider: 'local',
    label: 'new draft',
    fields: {},
  });
  done.resolve(ok(credential));
  await saving;
  assert.equal(f.session.getSnapshot().credentialDraft.label, 'new draft');
  assert.deepEqual(f.saved[0].configuration, { endpoint: 'local-only' });
  assert.deepEqual(f.saved[0].secrets, { secret: 'fixture-only' });
  assert.equal('secrets' in f.session.getSnapshot().credentials[0], false);
  f.disconnect();
}
{
  const f = fixture();
  const pending = deferred<ReturnType<typeof ok<ProviderModelCatalog>>>();
  f.ports.credentials.discoverModels = () => pending.promise;
  const read = f.session.discoverModels('local', 'one');
  await f.session.removeCredential('one');
  pending.resolve(ok(catalog('removed')));
  await read;
  assert.equal(f.session.getSnapshot().modelCatalogs.one, undefined);
  assert.deepEqual(f.session.getSnapshot().modelCatalogLoading, []);
  f.disconnect();
}
{
  const f = fixture();
  let calls = 0;
  const pending = deferred<ReturnType<typeof ok<CredentialSummary[]>>>();
  f.ports.credentials.list = async () =>
    ++calls === 1 ? pending.promise : ok([]);
  const read = f.session.refreshCredentials();
  await f.session.refreshCredentials();
  pending.resolve(ok([credential]));
  await read;
  assert.deepEqual(f.session.getSnapshot().credentials, []);
  f.disconnect();
}
{
  const f = fixture();
  const first = deferred<ReturnType<typeof ok<StudioSettingsSnapshot>>>();
  const calls: string[] = [];
  let disk = settings('studio');
  f.ports.update = async (scope, patch) => {
    calls.push(String(patch.autosave));
    disk =
      calls.length === 1 ? (await first.promise).value : settings(scope, patch);
    return ok(disk);
  };
  f.ports.get = async () => {
    calls.push('read');
    return ok(disk);
  };
  const one = f.session.update('studio', { autosave: 'focus' });
  const patch = { autosave: 'delay' };
  const two = f.session.update('studio', patch);
  patch.autosave = 'off';
  const read = f.session.load('studio');
  assert.deepEqual(calls, ['focus']);
  first.resolve(ok(settings('studio', { autosave: 'focus' })));
  await Promise.all([one, two, read]);
  assert.deepEqual(calls, ['focus', 'delay', 'read']);
  assert.equal(disk.values.autosave, 'delay');
  assert.equal(f.session.getSnapshot().studioPreferences.autosave, 'delay');
  f.disconnect();
}
{
  const f = fixture();
  const pending = deferred<ReturnType<typeof ok<StudioSettingsSnapshot>>>();
  let calls = 0;
  f.ports.update = async () => {
    calls++;
    return pending.promise;
  };
  const first = f.session.update('studio', { autosave: 'focus' });
  const queued = f.session.update('studio', { autosave: 'delay' });
  f.disconnect();
  const reconnect = f.session.connect();
  pending.resolve(ok(settings('studio', { autosave: 'focus' })));
  await Promise.all([first, queued]);
  assert.equal(
    calls,
    1,
    'Queued writes must not start after their owner closes',
  );
  assert.equal(f.session.getSnapshot().studioPreferences.autosave, 'off');
  reconnect();
}
{
  const f = fixture();
  f.ports.update = async () => {
    throw new Error('fixture write failure');
  };
  const failed = f.session.update('studio', { autosave: 'focus' });
  const recovered = f.session.reset('studio');
  await assert.rejects(failed, /fixture write failure/);
  await recovered;
  assert.equal(f.session.getSnapshot().studioPreferences.reset, true);
  f.disconnect();
}
{
  const f = fixture();
  const old = { providerId: 'local', modelId: 'old' };
  const next = { providerId: 'local', modelId: 'new' };
  const disk = (route: typeof old) =>
    JSON.stringify({ routes: { image: route } });
  f.session.applyAssetRouting(disk(old));
  f.session.setAssetRoutes({ image: next });
  f.session.applyAssetRouting(disk(old));
  assert.equal(
    f.session.getSnapshot().assetRoutes.image?.modelId,
    'new',
    'Polling must preserve unsaved route edits',
  );
  f.session.acknowledgeAssetRoute('image', old);
  assert.equal(
    f.session.getSnapshot().assetRoutes.image?.modelId,
    'new',
    'Late save must preserve a newer edit',
  );
  f.session.applyAssetRouting(disk(next));
  f.session.applyAssetRouting(disk(old));
  assert.equal(
    f.session.getSnapshot().assetRoutes.image?.modelId,
    'old',
    'After disk confirms the draft, subsequent external changes must be visible',
  );
  f.disconnect();
}
{
  const f = fixture();
  const old = deferred<ReturnType<typeof ok<StudioSettingsSnapshot>>>();
  f.ports.update = () => old.promise;
  const pending = f.session.update('studio', { autosave: 'focus' });
  f.disconnect();
  const reconnect = f.session.connect();
  await f.session.reset('studio');
  assert.equal(
    f.session.getSnapshot().studioPreferences.reset,
    true,
    'New owner must not wait for abandoned transport',
  );
  old.resolve(ok(settings('studio', { autosave: 'focus' })));
  await pending;
  assert.equal(f.session.getSnapshot().studioPreferences.reset, true);
  reconnect();
}
{
  const f = fixture();
  await f.session.refreshCredentials();
  const pending =
    deferred<Awaited<ReturnType<typeof f.ports.credentials.set>>>();
  f.ports.credentials.set = () => pending.promise;
  f.session.setCredentialDraft({
    provider: 'local',
    label: 'temporary',
    fields: { secret: 'fixture-only' },
  });
  const saving = f.session.saveCredential();
  f.disconnect();
  const reconnect = f.session.connect();
  pending.resolve({
    ok: false,
    error: { code: 'TEST_ERROR', message: 'old credential failure' },
  });
  assert.equal(
    await saving,
    undefined,
    'Closed credential writes must not report into the new view',
  );
  assert.deepEqual(f.session.getSnapshot().credentialDraft.fields, {});
  reconnect();
}
const paths = [
  'scripts/check-r9-settings-session.ts',
  'studio/electron/renderer/features/settings/index.ts',
  'studio/electron/renderer/features/settings/settings-session.ts',
  'studio/electron/renderer/features/settings/use-settings-session.ts',
  'studio/electron/renderer/features/settings/generation-tools.ts',
  'studio/electron/renderer/Workbench.tsx',
];
const output = mkdtempSync(resolve('artifacts/r9-settings-session-'));
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      groups: 13,
      scope:
        'P57-03 partial: settings state and asynchronous request ownership; complete panel/action acceptance pending',
      sources: Object.fromEntries(
        paths.map((path) => [
          path,
          createHash('sha256').update(readFileSync(path)).digest('hex'),
        ]),
      ),
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ passed: true, groups: 13, output }));
