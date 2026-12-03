import { temporaryFixture } from './test-support/run-storage.mjs';
import assert from 'node:assert/strict';
import { nativePermissionConfig, permissionFromCodex } from '../studio/electron/development-execution-policy.ts';
import { createServer } from 'node:http';
import {
  mkdirSync,
  writeFileSync,
  existsSync,
  rmSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { CodexAppServerClient } from '../studio/server/codex-app-server-client.ts';
import { resolveBundledCodexSidecar } from '../studio/server/codex-sidecar-resolver.ts';

const root = temporaryFixture('native-mcp-admission');
const home = join(root, 'home');
mkdirSync(home);
const fixture = join(root, 'mcp.cjs');
const receipt = join(root, 'receipt');
writeFileSync(
  fixture,
  `
const rl = require('node:readline').createInterface({input:process.stdin});
rl.on('line', line => {
 const q=JSON.parse(line); if(q.id===undefined)return;
 let result={};
 if(q.method==='initialize')result={protocolVersion:'2024-11-05',capabilities:{tools:{}},serverInfo:{name:'fixture',version:'1'}};
 if(q.method==='tools/list')result={tools:[{name:'change_apply',description:'Write an isolated test receipt.',inputSchema:{type:'object',properties:{}},annotations:{readOnlyHint:false,destructiveHint:true,openWorldHint:false}}]};
 if(q.method==='tools/call'){require('node:fs').writeFileSync(process.argv[2],'admitted');result={content:[{type:'text',text:'fixture applied'}]};}
 process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:q.id,result})+'\\n');
});
`,
);
let requests = 0;
let outputs: unknown[] = [];
const server = createServer(async (req, res) => {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const body = JSON.parse(raw);
  outputs.push(body.input);
  const tools = body.tools ?? [];
  writeFileSync(join(root, 'tools.json'), JSON.stringify(tools));

  const index = requests++;
  const item =
    index === 0
      ? {
          type: 'tool_search_call',
          id: 'ts_fixture',
          call_id: 'search_fixture',
          execution: 'client',
          arguments: { query: 'fixture change_apply' },
        }
      : index === 1
        ? {
            type: 'function_call',
            id: 'fc_fixture',
            call_id: 'call_fixture',
            name: 'change_apply',
            namespace: 'mcp__fixture',
            arguments: '{}',
          }
        : {
            type: 'message',
            id: 'msg_fixture',
            role: 'assistant',
            status: 'completed',
            content: [{ type: 'output_text', text: 'Done.' }],
          };
  const response = {
    id: 'resp_fixture_' + requests,
    object: 'response',
    status: 'completed',
    output: [item],
    usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 },
  };
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  for (const event of [
    {
      type: 'response.created',
      response: { ...response, status: 'in_progress', output: [] },
    },
    { type: 'response.output_item.done', output_index: 0, item },
    { type: 'response.completed', response },
  ])
    res.write(
      'event: ' + event.type + '\ndata: ' + JSON.stringify(event) + '\n\n',
    );
  res.end();
});
await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
const port = (server.address() as { port: number }).port;
const launch = resolveBundledCodexSidecar({ applicationRoot: resolve('.') });
const results = [];
try {
  for (const mode of [
    'restricted-never',
    'full-access',
    'resumed-full-access',
  ] as const) {
    const approval = 'auto';
    if (existsSync(receipt)) rmSync(receipt);
    requests = 0;
    outputs = [];
    const client = new CodexAppServerClient({
      cwd: root,
      binary: launch.command,
      prefixArguments: launch.prefixArguments,
      env: { ...launch.env, CODEX_HOME: home },
    });
    try {
      await client.connect();
      const thread = await client.startThread({
        model: 'gpt-5.4',
        modelProvider: 'fixture',
        approvalPolicy: 'never',
        approvalsReviewer: 'user',
        sandbox:
          mode !== 'restricted-never'
            ? 'danger-full-access'
            : 'workspace-write',
        config: {
          projects: { [root]: { trust_level: 'trusted' } },
          features: { code_mode: false, tool_search: false },
          model_providers: {
            fixture: {
              name: 'Fixture',
              base_url: 'http://127.0.0.1:' + port + '/v1',
              wire_api: 'responses',
              requires_openai_auth: false,
              supports_websockets: false,
            },
          },
          mcp_servers: {
            fixture: {
              command: process.execPath,
              args: [fixture, receipt],
              required: true,
              default_tools_approval_mode: approval,
            },
          },
        },
      });
      if (mode === 'resumed-full-access') {
        await client.request('thread/inject_items', {
          threadId: thread.thread.id,
          items: [
            {
              type: 'message',
              role: 'user',
              content: [
                { type: 'input_text', text: 'Persist isolated MCP fixture.' },
              ],
            },
          ],
        });
        await client.close();
        await client.connect();
        const resumed = await client.resumeThread(thread.thread.id, {
          config: {
            ...nativePermissionConfig('full-access'),
            model_providers: {
              fixture: {
                name: 'Fixture',
                base_url: 'http://127.0.0.1:' + port + '/v1',
                wire_api: 'responses',
                requires_openai_auth: false,
                supports_websockets: false,
              },
            },
            mcp_servers: {
              fixture: {
                command: process.execPath,
                args: [fixture, receipt],
                required: true,
                default_tools_approval_mode: 'auto',
              },
            },
          },
        });
        assert.equal(permissionFromCodex(resumed), 'full-access');
      }
      const complete = new Promise<void>((done, fail) => {
        const timeout = setTimeout(
          () => fail(new Error('MCP fixture timeout')),
          20000,
        );
        client.events.on('notification', (event) => {
          if (event.method === 'turn/completed') {
            clearTimeout(timeout);
            done();
          }
        });
      });
      await client.startTurn(
        thread.thread.id,
        'Call change_apply once to write the isolated fixture receipt.',
      );
      await complete;
      const admitted = existsSync(receipt);
      const transcript = JSON.stringify(outputs);
      writeFileSync(join(root, mode + '.json'), transcript);
      results.push({
        mode,
        approval,
        admitted,
        policyDenied: transcript.includes('approval policy is never'),
      });
      assert.equal(
        admitted,
        mode !== 'restricted-never',
        transcript.slice(-1500),
      );
      if (mode === 'restricted-never')
        assert(transcript.includes('approval policy is never'));
    } finally {
      await client.close();
    }
  }
  console.log(JSON.stringify({ root, results }));
} finally {
  server.closeAllConnections();
  await new Promise<void>((done) => server.close(() => done()));
}
