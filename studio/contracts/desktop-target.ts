/** Build identities, not runtime/device qualifications. No OS access here. */
export type DesktopTarget = 'windows-x86_64' | 'linux-x86_64' | 'linux-aarch64' | 'macos-x86_64' | 'macos-aarch64';
export function desktopTarget(platform: string, arch: string): DesktopTarget {
  const cpu=arch==='x64'?'x86_64':arch==='arm64'?'aarch64':undefined;
  const os=platform==='win32'?'windows':platform==='linux'?'linux':platform==='darwin'?'macos':undefined;
  if(!cpu||!os||(os==='windows'&&cpu!=='x86_64'))throw Error('NATIVE_TARGET_UNSUPPORTED');
  return `${os}-${cpu}` as DesktopTarget;
}
