import {packageMobile} from '../../packaging/mobile/package.mjs';
import {statSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';

try {
  const [prepared, options] = process.argv.slice(2);
  const settings = JSON.parse(options);
  const frameworkRoot = join(dirname(fileURLToPath(import.meta.url)), 'framework');
  const result = packageMobile(prepared, {...settings, frameworkRoot});
  process.stdout.write(JSON.stringify({
    buildId: result.buildId, projectRevision: result.projectRevision, artifact: result.artifact,
    bytes: statSync(result.artifact).size, sha256: result.artifactFiles[result.artifact],
    applicationId: settings.androidApp.applicationId, signing: result.signing, sdkVersions: result.sdkVersions,
  }));
} catch (error) {
  process.stderr.write(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
