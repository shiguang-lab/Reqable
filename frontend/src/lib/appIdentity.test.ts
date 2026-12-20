import { describe, expect, it } from 'vitest';
import { appIdentityRows, appIdentityText } from './appIdentity';

describe('app identity', () => {
  it('lists version, build, system, and architecture', () => {
    expect(appIdentityRows({ version: '1.0.4', build: '5', os: 'darwin', arch: 'arm64' })).toEqual([
      { label: '版本', value: '1.0.4' },
      { label: 'Build', value: '5' },
      { label: '系统', value: 'macOS' },
      { label: '架构', value: 'arm64' },
    ]);
  });

  it('formats a copyable identity block', () => {
    expect(appIdentityText({ version: '1.0.4', build: '5', os: 'darwin', arch: 'amd64' })).toBe('Askable 1.0.4 (5)\nmacOS x64');
  });
});
