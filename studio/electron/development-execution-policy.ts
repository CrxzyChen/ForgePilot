import type { SandboxPolicy } from '../../generated/codex-app-server/v2/SandboxPolicy.ts';
import type { ApprovalsReviewer } from '../../generated/codex-app-server/v2/ApprovalsReviewer.ts';

export type NativePermissionMode = 'on-request' | 'auto-review' | 'full-access';
// Read-only is retained only to display/resume existing Codex configurations.
export type DevelopmentPermission = NativePermissionMode | 'read-only';

/** Autonomous Goal turns also read the native session config, not just turn overrides. */
export function nativePermissionConfig(permission: DevelopmentPermission) {
  const policy = developmentExecutionPolicy(permission, 'goal', null);
  return {
    approval_policy: policy.approvalPolicy,
    approvals_reviewer: policy.approvalsReviewer,
    sandbox_mode: policy.sandbox,
  };
}

/** Exact native Codex presets; Goal and Agent do not grant extra authority. */
export function developmentExecutionPolicy(
  permission: DevelopmentPermission,
  _mode: string,
  projectRoot: string | null,
): {
  approvalPolicy: 'never' | 'on-request';
  approvalsReviewer: ApprovalsReviewer;
  sandbox: 'read-only' | 'workspace-write' | 'danger-full-access';
  sandboxPolicy: SandboxPolicy;
} {
  if (permission === 'full-access')
    return {
      approvalPolicy: 'never',
      approvalsReviewer: 'user',
      sandbox: 'danger-full-access',
      sandboxPolicy: { type: 'dangerFullAccess' },
    };
  if (permission === 'read-only')
    return {
      approvalPolicy: 'on-request',
      approvalsReviewer: 'user',
      sandbox: 'read-only',
      sandboxPolicy: { type: 'readOnly', networkAccess: false },
    };
  return {
    approvalPolicy: 'on-request',
    approvalsReviewer: permission === 'auto-review' ? 'auto_review' : 'user',
    sandbox: 'workspace-write',
    sandboxPolicy: {
      type: 'workspaceWrite',
      writableRoots: projectRoot ? [projectRoot] : [],
      networkAccess: false,
      excludeTmpdirEnvVar: false,
      excludeSlashTmp: false,
    },
  };
}
export function permissionFromCodex(value: {
  approvalPolicy?: unknown;
  approvalsReviewer?: unknown;
  sandbox?: { type?: string };
}): DevelopmentPermission {
  if (
    value.sandbox?.type === 'dangerFullAccess' &&
    value.approvalPolicy === 'never'
  )
    return 'full-access';
  if (value.sandbox?.type === 'readOnly') return 'read-only';
  return ['auto_review', 'guardian_subagent'].includes(
    String(value.approvalsReviewer),
  )
    ? 'auto-review'
    : 'on-request';
}
