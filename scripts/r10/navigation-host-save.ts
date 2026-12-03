import assert from 'node:assert/strict';
import { join } from 'node:path';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { NativeSessionHost } from '../../studio/workspace/session-host-service.ts';
import { PlayerSaveStore } from '../../studio/runtime-host/player-save-store.ts';

export async function checkNavigationHostSave(
  root: string,
  binary: string,
  output: string,
  label: string,
) {
  const rows = [];
  try {
    for (const host of ['direct', 'worker'] as const) {
      for (const tick of [11, 202, 203]) {
        const storeRoot = join(output, `${label}-${host}-save-${tick}`);
        const store = new PlayerSaveStore(storeRoot, 'fixture:navigation-save');
        const sessions: Array<NativeProjectSession | NativeSessionHost> = [];
        const open = async () => {
          const session =
            host === 'direct'
              ? await NativeProjectSession.open(root, binary, { observe: true })
              : await NativeSessionHost.open(root, binary, {
                  observe: true,
                  persistence: {
                    root: storeRoot,
                    gameId: 'fixture:navigation-save',
                  },
                });
          sessions.push(session);
          return session;
        };
        const save = async (
          session: NativeProjectSession | NativeSessionHost,
          slot: string,
        ) => {
          if (host === 'direct')
            await (session as NativeProjectSession).savePersistent(store, slot);
          else await (session as NativeSessionHost).savePersistent(slot);
          const loaded = store.read(slot);
          assert.equal(loaded.status, 'loaded');
          return loaded;
        };
        const advance = async (
          session: NativeProjectSession | NativeSessionHost,
          count: number,
        ) => {
          for (let n = 0; n < count; n += 8) {
            const result = await session.advance(
              Array.from({ length: Math.min(8, count - n) }, () => []),
            );
            assert.equal(result.failure, null, JSON.stringify(result.failure));
          }
        };
        try {
          const reference = await open(),
            writer = await open();
          await advance(reference, tick);
          await advance(writer, tick);
          const original = await save(writer, 'saved');
          assert.deepEqual(original, await save(reference, 'reference'));
          const writerPid =
            host === 'direct' ? writer.pid : null;
          await writer.close();
          const reader = await open();
          if (host === 'direct') {
            assert.notEqual(reader.pid, writerPid);
            await (reader as NativeProjectSession).loadPersistent(store, 'saved');
          } else await (reader as NativeSessionHost).loadPersistent('saved');
          assert.equal(reader.tick, tick);
          assert.deepEqual(await save(reader, 'restored'), original);
          const keys = [{ object: 'fixture:body', component: 'instance:t' }];
          for (let step = 0; step < 32; step++) {
            await advance(reference, 1);
            await advance(reader, 1);
            assert.deepEqual(
              await save(reader, 'restored'),
              await save(reference, 'reference'),
            );
            assert.deepEqual(
              (await reader.observe(keys)).components,
              (await reference.observe(keys)).components,
            );
          }
          rows.push({
            host,
            savedTick: tick,
            finalTick: reader.tick,
            writerPid,
            readerPid:
              host === 'direct' ? reader.pid : null,
          });
        } finally {
          await Promise.allSettled(sessions.map((s) => s.close()));
        }
      }
    }
  } finally {
    await NativeSessionHost.shutdownIdleWorkers();
  }
  return rows;
}
