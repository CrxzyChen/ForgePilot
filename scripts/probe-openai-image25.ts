import { app, safeStorage } from 'electron';
import { join, resolve } from 'node:path';
import { mkdirSync, writeFileSync } from 'node:fs';
import { CredentialVaultService } from '../studio/settings/credential-vault-service.ts';
import { ProviderModelCatalogService } from '../studio/settings/provider-model-catalog-service.ts';
// Explicit user-authorized capability probe. Secrets remain inside this process.
app.setPath('userData', join(app.getPath('appData'), 'AI Game Studio'));
await app.whenReady().then(async () => {
  try {
    const vault = new CredentialVaultService(
      join(
        app.getPath('appData'),
        'AI Game Studio',
        'credentials',
        'vault.json',
      ),
      {
        available: () => safeStorage.isEncryptionAvailable(),
        encrypt: (v) => safeStorage.encryptString(v),
        decrypt: (v) => safeStorage.decryptString(v),
      },
    );
    const profiles = vault.list().filter((c) => c.provider === 'openai');
    if (profiles.length !== 1)
      throw Error('Expected exactly one OpenAI profile; selection required.');
    const credential = profiles[0];
    const catalog = new ProviderModelCatalogService({
      resolveCredential: (id) => vault.resolveProfile(id),
      fetchImpl: (url, init) =>
        fetch(url, { ...init, signal: AbortSignal.timeout(45000) }),
    });
    const result = await catalog.discover({
      providerId: 'openai',
      credentialId: credential.id,
      refresh: true,
    });
    const image2 = process.argv.includes('--image2');
    const targets = image2
      ? ['gpt-image-2']
      : ['gpt-image-2.5-sunburst', 'gpt-image-2.5-flare'];
    const matches = result.models.filter((m) =>
      targets.some((id) => m.id === id || m.id.startsWith(id + '-')),
    );
    const profile = vault.resolveProfile(credential.id),
      base = (
        profile.configuration.baseUrl || 'https://api.openai.com/v1'
      ).replace(/\/+$/u, '');
    if (base !== 'https://api.openai.com/v1')
      throw Error('Probe requires official OpenAI host.');
    const headers: Record<string, string> = {
      Authorization: `Bearer ${profile.secrets.apiKey}`,
    };
    if (profile.configuration.organization)
      headers['OpenAI-Organization'] = profile.configuration.organization;
    if (profile.configuration.project)
      headers['OpenAI-Project'] = profile.configuration.project;
    const access = [];
    for (const model of targets) {
      const response = await fetch(`${base}/models/${model}`, {
        headers,
        signal: AbortSignal.timeout(45000),
      });
      const body = (await response.json()) as {
        id?: string;
        error?: { code?: string; type?: string };
      };
      access.push({
        model,
        status: response.status,
        returnedId: body.id,
        errorCode: body.error?.code,
        errorType: body.error?.type,
      });
    }
    const evidence = {
      timestamp: new Date().toISOString(),
      credentialLabel: credential.label,
      source: result.source,
      models: matches,
      access,
      scope: 'Model catalog and model retrieval only; generation not tested',
    };
    const dir = resolve('work/image25-probe');
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, image2 ? 'catalog-image2.json' : 'catalog.json'),
      JSON.stringify(evidence, null, 2),
    );
    console.log(JSON.stringify(evidence));
  } catch (e) {
    console.error(
      JSON.stringify({
        failed: true,
        code: (e as { code?: string }).code ?? 'PROBE_FAILED',
      }),
    );
    process.exitCode = 1;
  } finally {
    app.quit();
  }
});
