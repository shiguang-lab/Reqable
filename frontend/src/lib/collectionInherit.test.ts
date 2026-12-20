import { describe, expect, it } from 'vitest';
import { mergeHeaderRows, mergeScripts } from './collectionInherit';

describe('mergeHeaderRows', () => {
  it('lets request win on key collision', () => {
    const merged = mergeHeaderRows(
      [
        { key: 'A', value: 'collection' },
        { key: 'B', value: 'only-collection' },
      ],
      [
        { key: 'A', value: 'request' },
        { key: 'C', value: 'only-request' },
      ]
    );
    expect(merged).toEqual([
      { key: 'B', value: 'only-collection' },
      { key: 'A', value: 'request' },
      { key: 'C', value: 'only-request' },
    ]);
  });

  it('skips disabled collection rows', () => {
    const merged = mergeHeaderRows(
      [{ key: 'X', value: '1', disabled: true }],
      [{ key: 'Y', value: '2' }]
    );
    expect(merged).toEqual([{ key: 'Y', value: '2' }]);
  });
});

describe('mergeScripts', () => {
  it('concatenates collection then request', () => {
    const out = mergeScripts(true, 'def onRequest():\n  pass', true, 'def onResponse():\n  pass');
    expect(out.enabled).toBe(true);
    expect(out.script).toContain('onRequest');
    expect(out.script).toContain('onResponse');
  });

  it('disables when both empty', () => {
    expect(mergeScripts(false, '', true, '  ')).toEqual({ enabled: false, script: '' });
  });
});
