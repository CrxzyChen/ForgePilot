import { scratchDirectory, holdWorkspaceScratch } from '../studio/workspace/workspace-storage.mjs';

// Also inherited by Python, native tools and Node workers launched by a check.
process.once('exit', holdWorkspaceScratch());
const temp = scratchDirectory('temp');
Object.assign(process.env, { TMP: temp, TEMP: temp, TMPDIR: temp });
