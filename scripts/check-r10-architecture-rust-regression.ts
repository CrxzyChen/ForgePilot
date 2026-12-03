import { readFileSync } from 'node:fs';
import { digest } from './r10/architecture-inventory.ts';
import { compareRustReports } from './r10/architecture-rust-comparison.ts';
import { executeRustRegression } from './r10/architecture-rust-regression.ts';

const args = process.argv.slice(2);
if (args.length === 0) {
  executeRustRegression();
} else if (args.length === 3 && args[0] === '--compare') {
  try {
    const before = readFileSync(args[1]!);
    const after = readFileSync(args[2]!);
    const result = compareRustReports(JSON.parse(before.toString('utf8')), JSON.parse(after.toString('utf8')));
    console.log(JSON.stringify({
      ...result,
      inputs: { beforeSha256: digest(before), afterSha256: digest(after) },
    }, null, 2));
    if (!result.originalCasesPreserved || result.after.status === 'FAIL') process.exitCode = 1;
  } catch (error) {
    console.error(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
    process.exitCode = 2;
  }
} else {
  console.error('Usage: check-r10-architecture-rust-regression.ts [--compare <before.json> <after.json>]');
  process.exitCode = 2;
}
