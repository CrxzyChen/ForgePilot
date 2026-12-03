import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, extname, join, relative, resolve } from "node:path";
import ts from "typescript";

const root = resolve(".");
const base = resolve("artifacts/project-hygiene");
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, "run-"));
const cases: Array<{ id: string; details: unknown }> = [];
const hashes: Record<string, string> = {};
function read(path: string) {
  const bytes = readFileSync(path);
  hashes[relative(root, resolve(path)).replaceAll("\\", "/")] = createHash(
    "sha256",
  )
    .update(bytes)
    .digest("hex");
  return bytes.toString("utf8");
}
function files(directory: string): string[] {
  return readdirSync(directory, { recursive: true })
    .filter((p): p is string => typeof p === "string")
    .map((p) => join(directory, p))
    .filter((p) => statSync(p).isFile());
}

try {
  const retired = JSON.parse(
    read("docs/testing/PROJECT-CLEANUP-INVENTORY.json"),
  ) as {
    removedScripts: Array<{ path: string }>;
    retiredCommands: Array<{ name: string; command: string }>;
  };
  for (const item of retired.removedScripts)
    assert(!existsSync(item.path), `Retired runner returned: ${item.path}`);
  const pkg = JSON.parse(read("package.json")) as {
    scripts: Record<string, string>;
  };
  for (const item of retired.retiredCommands)
    assert.notEqual(
      pkg.scripts[item.name],
      item.command,
      `Retired command returned: ${item.name}`,
    );
  for (const [name, command] of Object.entries(pkg.scripts)) {
    for (const match of command.matchAll(/npm run ([\w:-]+)/gu))
      assert(
        pkg.scripts[match[1]!],
        `Dangling npm dependency: ${name} -> ${match[1]}`,
      );
    for (const match of command.matchAll(
      /scripts\/[\w./-]+\.(?:ts|mjs|js|cjs|py|ps1)/gu,
    ))
      assert(existsSync(match[0]), `Missing npm entrypoint: ${match[0]}`);
    assert(
      !/--bin (?:native-runtime|runtime-benchmark|project-script-host|script-host-probe)\b/u.test(
        command,
      ),
      `Retired executable in ${name}`,
    );
  }
  cases.push({
    id: "retired-runners-and-command-closure",
    details: {
      deletedRunners: retired.removedScripts.length,
      retiredCommands: retired.retiredCommands.length,
      currentCommands: Object.keys(pkg.scripts).length,
    },
  });

  let modules = 0,
    imports = 0;
  const forbidden = new Set([
    "ProjectScriptRuntime",
    "ProjectScriptHost",
    "RuntimeSessionService",
    "RuntimeComputation",
    "AudioRuntime",
    "collect_frame_inputs",
  ]);
  for (const file of ["scripts", "studio", "app", "components", "lib"]
    .flatMap(files)
    .filter((p) => /\.(?:ts|tsx|mjs|js|cjs)$/u.test(p))) {
    const tree = ts.createSourceFile(
      file,
      read(file),
      ts.ScriptTarget.Latest,
      true,
    );
    modules++;
    function visit(node: ts.Node) {
      if (ts.isStringLiteralLike(node))
        assert(
          !/(?:^|\/)work\/projects\/[^/]+/u.test(node.text.replaceAll("\\", "/")),
          `Source depends on a local game project: ${file} -> ${node.text}`,
        );
      if (ts.isIdentifier(node))
        assert(
          !forbidden.has(node.text),
          `Retired API identifier in ${file}: ${node.text}`,
        );
      let spec: ts.Node | undefined;
      if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node))
        spec = node.moduleSpecifier;
      else if (
        ts.isCallExpression(node) &&
        (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
          (ts.isIdentifier(node.expression) &&
            node.expression.text === "require"))
      )
        spec = node.arguments[0];
      if (spec && ts.isStringLiteral(spec) && spec.text.startsWith(".")) {
        imports++;
        const target = resolve(dirname(file), spec.text.split("?")[0]!);
        const stem = target.slice(0, target.length - extname(target).length);
        const candidates = [
          target,
          `${target}.ts`,
          `${target}.tsx`,
          `${target}.js`,
          `${stem}.ts`,
          `${stem}.tsx`,
          join(target, "index.ts"),
          join(target, "index.js"),
          join(target, "index.mjs"),
        ];
        assert(
          candidates.some((p) => existsSync(p) && statSync(p).isFile()),
          `Missing source import: ${file} -> ${spec.text}`,
        );
      }
      ts.forEachChild(node, visit);
    }
    visit(tree);
  }
  cases.push({
    id: "current-source-import-closure-and-retired-api-absence",
    details: { modules, imports },
  });

  const installed = read("sdk/game-sdk/game-sdk.d.ts");
  const declarations = ["templates", "fixtures"]
    .flatMap(files)
    .filter((p) => p.replaceAll("\\", "/").endsWith("/scripts/game-sdk.d.ts"));
  for (const file of declarations)
    assert.equal(
      read(file),
      installed,
      `Divergent installed declaration: ${file}`,
    );
  for (const name of ["tank-arena", "pong-2d", "collect-room-3d"]) {
    assert(
      !existsSync(join("examples", name)),
      `Historical SDK game returned: ${name}`,
    );
    const fixtureRoot = join("fixtures/authoring", name);
    const profile = JSON.parse(read(join(fixtureRoot, "fixture.json")));
    assert.equal(profile.gameplay, false);
    assert.equal(profile.scope, "editor-resource-transaction-tests-only");
    const manifest = JSON.parse(
      read(join(fixtureRoot, "scripts/runtime.json")),
    );
    assert.match(manifest.version, /^game-project\/[2-8]$/u);
    assert.deepEqual(manifest.systems, []);
  }
  cases.push({
    id: "sole-installed-sdk-and-authoring-fixture-boundary",
    details: {
      declarations: declarations.length,
      authoringFixtures: 3,
      gameplay: false,
    },
  });

  const player = [
    "main.rs", "entry.rs", "bootstrap.rs", "package.rs", "host/mod.rs", "host/render.rs",
  ].map((path) => read(`crates/player/src/${path}`)).join("\n");
  for (const identifier of forbidden)
    assert(
      !new RegExp(`\\b${identifier}\\b`, "u").test(player),
      `Dead legacy Player code returned: ${identifier}`,
    );
  const host = read("crates/player/src/host/mod.rs");
  assert(!host.includes("native_host:"), "Window must not own a second live runtime");
  assert(!host.includes("step_save_batch"), "Synchronous window Tick fallback returned");
  assert(!host.includes("NativePlayer::open"), "Window cannot create a fallback runtime");
  assert(!existsSync("crates/player/src/animation_socket_snapshot.rs"));
  const cargo = read("crates/engine-runtime/Cargo.toml");
  assert(
    !/name\s*=\s*"(?:native-runtime|runtime-benchmark|project-script-host|script-host-probe)"/u.test(
      cargo,
    ),
  );
  for (const file of files("crates").filter((path) => extname(path) === ".rs"))
    assert(
      !/CARGO_BIN_EXE_(?:native-runtime|runtime-benchmark|project-script-host|script-host-probe)\b/u.test(
        read(file),
      ),
      `Retired Cargo executable in ${file}`,
    );
  assert(
    !read("studio/server/engine-mcp-server.ts").includes(
      "runtime.compare_player",
    ),
    "Retired JSON-world Player comparison tool returned",
  );
  let checkedDirectories = 0;
  for (const directory of [
    "target/debug",
    "target/release",
    "target/debug/deps",
    "target/release/deps",
  ]) {
    if (!existsSync(directory)) continue;
    checkedDirectories++;
    for (const name of readdirSync(directory))
      assert(
        !/^(?:project[-_]script[-_]host|script[-_]host[-_]probe|runtime[-_]benchmark|native[-_]runtime)(?:[-.]|$)/u.test(
          name,
        ),
        `Obsolete build product: ${directory}/${name}`,
      );
  }
  cases.push({
    id: "dead-player-code-and-old-build-products-absent",
    details: { checkedDirectories },
  });
  for (const [file, hash] of Object.entries(hashes))
    assert.equal(
      createHash("sha256").update(readFileSync(file)).digest("hex"),
      hash,
      `Input changed during audit: ${file}`,
    );
  writeFileSync(
    join(output, "result.json"),
    JSON.stringify(
      {
        version: "project-hygiene-result/1",
        status: "PASS",
        qualification: "NOT_EVALUATED",
        cases,
        hashes,
      },
      null,
      2,
    ),
  );
  console.log(`PASS project hygiene ${cases.length} groups: ${output}`);
} catch (error) {
  writeFileSync(
    join(output, "result.json"),
    JSON.stringify(
      {
        version: "project-hygiene-result/1",
        status: "FAIL",
        qualification: "NOT_EVALUATED",
        cases,
        error: error instanceof Error ? error.stack : String(error),
        hashes,
      },
      null,
      2,
    ),
  );
  throw error;
}
