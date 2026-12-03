import { resolve } from 'node:path';
import { NATIVE_PREVIEW_COMMANDS } from '../contracts/native-preview.ts';
import { ProjectError } from '../contracts/project.ts';
import { assertJsonReturnBudget } from '../contracts/json-return-budget.ts';
import type { StudioCommandRegistry } from '../workspace/studio-command-registry.ts';

type Owner = Pick<StudioCommandRegistry, 'executeNativeLive'>;
type Lane = 'operation' | 'stop' | 'status';
const pending = new WeakMap<Owner, Set<Lane>>();
const WAIT_MS = 75000;

export async function dispatchNativePreview(
  owner: Owner,
  activeRoot: string | null | undefined,
  projectRoot: unknown,
  command: unknown,
  input: unknown,
  isCurrent: () => boolean,
) {
  const changed = () =>
    new ProjectError('WORKSPACE_CHANGED', '原生游戏预览所属项目已切换。');
  if (
    !activeRoot ||
    typeof projectRoot !== 'string' ||
    resolve(projectRoot) !== activeRoot ||
    !isCurrent()
  )
    throw changed();
  if (
    typeof command !== 'string' ||
    !(NATIVE_PREVIEW_COMMANDS as readonly string[]).includes(command)
  )
    throw new ProjectError(
      'NATIVE_PREVIEW_ARGUMENT',
      '仅支持 Player 原生游戏预览命令。',
    );
  const budget = {
    exceeded: () =>
      new ProjectError(
        'NATIVE_PREVIEW_RETURN_LIMIT',
        '原生游戏预览数据超过返回上限。',
      ),
    invalid: () =>
      new ProjectError('NATIVE_PREVIEW_PROTOCOL', '原生游戏预览数据无效。'),
  };
  assertJsonReturnBudget(input, 8192, budget);
  const lane: Lane =
    command === 'player.preview.stop'
      ? 'stop'
      : command === 'player.preview.status'
        ? 'status'
        : 'operation';
  const lanes = pending.get(owner) ?? new Set<Lane>();
  if (lanes.has(lane))
    throw new ProjectError(
      'NATIVE_PREVIEW_BRIDGE_BUSY',
      '该原生游戏预览通道仍有未结束的请求。',
    );
  lanes.add(lane);
  pending.set(owner, lanes);
  // A timed-out caller does not cancel the underlying service or free its slot.
  // Keep stop/status available, and release only when the actual call settles.
  return new Promise<unknown>((accept, reject) => {
    let expired = false;
    const timer = setTimeout(() => {
      expired = true;
      reject(
        isCurrent()
          ? new ProjectError(
              'NATIVE_PREVIEW_BRIDGE_TIMEOUT',
              '原生游戏预览等待超时；底层操作尚未确认结束。',
            )
          : changed(),
      );
    }, WAIT_MS);
    const release = () => {
      clearTimeout(timer);
      lanes.delete(lane);
      if (!lanes.size) pending.delete(owner);
    };
    void Promise.resolve()
      .then(() => {
        if (!isCurrent()) throw changed();
        return owner.executeNativeLive(command, input);
      })
      .then(
        (result) => {
          release();
          if (expired) return;
          try {
            if (!isCurrent()) throw changed();
            assertJsonReturnBudget(result, 8192, budget);
            accept(result);
          } catch (error) {
            reject(error);
          }
        },
        (error) => {
          release();
          if (!expired) reject(error);
        },
      );
  });
}
