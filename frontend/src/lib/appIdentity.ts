export interface AppIdentity {
  version: string;
  build: string;
  arch: string;
  os: string;
}

export function systemLabel(os: string): string {
  switch (os) {
    case 'darwin':
      return 'macOS';
    case 'windows':
      return 'Windows';
    case 'linux':
      return 'Linux';
    default:
      return os || '—';
  }
}

export function archLabel(arch: string): string {
  switch (arch) {
    case 'arm64':
      return 'arm64';
    case 'amd64':
      return 'x64';
    default:
      return arch || '—';
  }
}

export function appIdentityRows(info: AppIdentity): Array<{ label: string; value: string }> {
  return [
    { label: '版本', value: info.version || '—' },
    { label: 'Build', value: info.build || '—' },
    { label: '系统', value: systemLabel(info.os) },
    { label: '架构', value: archLabel(info.arch) },
  ];
}

export function appIdentityText(info: AppIdentity): string {
  return [`Askable ${info.version || '—'} (${info.build || '—'})`, `${systemLabel(info.os)} ${archLabel(info.arch)}`].join('\n');
}
