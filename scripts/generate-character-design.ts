import { app, safeStorage } from 'electron';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { CredentialVaultService } from '../studio/settings/credential-vault-service.ts';

// User-authorized local bridge to the unmodified, bundled imagegen CLI.
// Credentials are passed only in the child environment, never argv or files.
app.setPath('userData', join(app.getPath('appData'), 'AI Game Studio'));
await app.whenReady().then(async () => {
  try {
    const stage = process.argv
      .find((arg) => arg.startsWith('--stage='))
      ?.slice(8);
    const workflowStudy = process.argv.includes('--workflow-study');
    const repairStudy = process.argv.includes('--repair-study');
    const repairRoot = resolve('output/imagegen/white-dress-workflow-v4');
    const repairPlan = repairStudy
      ? (JSON.parse(readFileSync(join(repairRoot, 'repairs.json'), 'utf8')) as {
          jobs: { id: string; inputs: string[] }[];
        })
      : null;
    const repairJob = repairPlan?.jobs.find((job) => job.id === stage);
    const workflowRoot = resolve('output/imagegen/white-dress-workflow-v3');
    const workflow = workflowStudy
      ? (JSON.parse(readFileSync(join(workflowRoot, 'plan.json'), 'utf8')) as {
          parts: { id: string }[];
        })
      : null;
    const stages = repairPlan
      ? repairPlan.jobs.map((job) => job.id)
      : workflow
        ? ['assembly', ...workflow.parts.map((part) => part.id)]
        : ['front', 'turnaround', 'details'];
    if (!stage || !stages.includes(stage)) throw new Error('INVALID_STAGE');
    const volumeStudy = process.argv.includes('--volume-study');
    const revision = process.argv.includes('--revision=2') ? '-r2' : '';
    const outputDir = resolve(
      repairStudy
        ? 'output/imagegen/white-dress-workflow-v4'
        : workflowStudy
          ? 'output/imagegen/white-dress-workflow-v3'
          : volumeStudy
            ? 'output/imagegen/white-dress-volume-v2'
            : 'output/imagegen/white-dress-design-v1',
    );
    const output = join(outputDir, `${stage}${revision}.png`);
    const prompt = join(outputDir, `${stage}${revision}.txt`);
    const reference = resolve(
      'work/r7-studies/r7-white-dress-study/references/character.png',
    );
    const inputs = repairJob
      ? (revision
          ? (JSON.parse(
              readFileSync(
                join(outputDir, `${stage}${revision}.job.json`),
                'utf8',
              ),
            ).inputs as string[])
          : repairJob.inputs
        ).map((input) => resolve(input))
      : workflowStudy
        ? [
            reference,
            resolve('output/imagegen/white-dress-volume-v2/front.png'),
          ]
        : stage === 'front'
          ? [reference]
          : [reference, join(outputDir, 'front.png')];
    if (existsSync(output)) throw new Error('OUTPUT_ALREADY_EXISTS');
    if (
      workflowStudy &&
      stage !== 'assembly' &&
      !existsSync(join(workflowRoot, 'assembly.png'))
    )
      throw new Error('ASSEMBLY_REQUIRED');
    for (const input of [...inputs, prompt])
      if (!existsSync(input)) throw new Error('MISSING_INPUT');
    const vault = new CredentialVaultService(
      join(
        app.getPath('appData'),
        'AI Game Studio',
        'credentials',
        'vault.json',
      ),
      {
        available: () => safeStorage.isEncryptionAvailable(),
        encrypt: (value) => safeStorage.encryptString(value),
        decrypt: (value) => safeStorage.decryptString(value),
      },
    );
    const profiles = vault
      .list()
      .filter((entry) => entry.provider === 'openai');
    if (profiles.length !== 1) throw new Error('CREDENTIAL_SELECTION_REQUIRED');
    const profile = vault.resolveProfile(profiles[0].id);
    if (
      (profile.configuration.baseUrl || 'https://api.openai.com/v1').replace(
        /\/+$/u,
        '',
      ) !== 'https://api.openai.com/v1'
    )
      throw new Error('OFFICIAL_HOST_REQUIRED');
    const key = profile.secrets.apiKey;
    if (!key) throw new Error('MISSING_KEY');
    const args = [
      join(
        app.getPath('home'),
        '.codex/skills/.system/imagegen/scripts/image_gen.py',
      ),
      'edit',
      '--model',
      'gpt-image-2',
      ...inputs.flatMap((input) => ['--image', input]),
      '--prompt-file',
      prompt,
      '--quality',
      'high',
      '--size',
      stage === 'front' && !volumeStudy ? '1024x1536' : '2048x1536',
      '--output-format',
      'png',
      '--out',
      output,
      '--no-augment',
    ];
    const env = {
      ...process.env,
      OPENAI_API_KEY: key,
      OPENAI_BASE_URL: 'https://api.openai.com/v1',
      OPENAI_ORG_ID: profile.configuration.organization || '',
      OPENAI_PROJECT_ID: profile.configuration.project || '',
    };
    mkdirSync(outputDir, { recursive: true });
    const startedAt = new Date().toISOString();
    console.log(
      JSON.stringify({
        stage,
        model: 'gpt-image-2',
        status: 'submitting',
        output,
      }),
    );
    const exitCode = await new Promise<number>((accept, reject) => {
      const child = spawn('python', args, {
        env,
        windowsHide: true,
        shell: false,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      // Buffer before redaction so a secret cannot leak across chunk boundaries.
      let log = '';
      child.stdout.on('data', (chunk) => {
        log += String(chunk);
      });
      child.stderr.on('data', (chunk) => {
        log += String(chunk);
      });
      child.on('error', () => reject(new Error('CLI_START_FAILED')));
      child.on('close', (code) => {
        console.log(
          log
            .split(key)
            .join('[REDACTED]')
            .replace(/sk-[A-Za-z0-9_-]+/gu, '[REDACTED]'),
        );
        accept(code ?? 1);
      });
    });
    const hash = (path: string) =>
      createHash('sha256').update(readFileSync(path)).digest('hex');
    writeFileSync(
      join(outputDir, `${stage}${revision}.receipt.json`),
      JSON.stringify(
        {
          stage,
          model: 'gpt-image-2',
          startedAt,
          finishedAt: new Date().toISOString(),
          exitCode,
          inputs: inputs.map((path) => ({ path, sha256: hash(path) })),
          promptSha256: hash(prompt),
          output: existsSync(output)
            ? { path: output, sha256: hash(output) }
            : null,
        },
        null,
        2,
      ),
    );
    process.exitCode = exitCode;
  } catch (error) {
    console.error(
      JSON.stringify({
        failed: true,
        code: (error as { code?: string }).code ?? 'DESIGN_GENERATION_FAILED',
      }),
    );
    process.exitCode = 1;
  } finally {
    app.quit();
  }
});
