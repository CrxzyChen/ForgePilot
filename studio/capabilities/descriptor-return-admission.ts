import { ProjectError } from '../contracts/project.ts';
import { assertJsonReturnBudget } from '../contracts/json-return-budget.ts';

export const DESCRIPTOR_RETURN_BUDGET_BYTES = 1024 * 1024;
type DescriptorOperation = 'component.types' | 'runtime.sdk.describe';

/** Cold discovery data admission; no aggregate serialization or cache. */
export function assertDescriptorReturnBudget(
  value: unknown,
  operation: DescriptorOperation,
): void {
  assertJsonReturnBudget(value, DESCRIPTOR_RETURN_BUDGET_BYTES, {
    exceeded: () =>
      new ProjectError(
        'DESCRIPTOR_RETURN_BUDGET_EXCEEDED',
        '描述信息的 JSON 返回数据不能超过 1 MiB，请缩小组件描述或修正 SDK 选择。',
        { operation, maxReturnedBytes: DESCRIPTOR_RETURN_BUDGET_BYTES },
      ),
    invalid: () =>
      new ProjectError(
        'DESCRIPTOR_RETURN_INVALID',
        '描述信息必须是无循环的普通 JSON 数据。',
        { operation },
      ),
  });
}
