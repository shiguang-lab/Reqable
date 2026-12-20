import { describe, expect, it } from 'vitest';
import type { TrafficRecord } from '../types/models';
import { diffHttpRecords } from './compareDiff';

function rec(partial: Partial<TrafficRecord>): TrafficRecord {
  return {
    id: '1',
    method: 'GET',
    path: '/',
    protocol: 'HTTP/1.1',
    reqHeaders: [],
    respHeaders: [],
    reqBodySize: 0,
    respBodySize: 0,
    reqIsBinary: false,
    respIsBinary: false,
    mediaCategory: 'other',
    ...partial,
  } as TrafficRecord;
}

describe('diffHttpRecords', () => {
  it('compares binary bodies by hex', () => {
    const left = rec({ respIsBinary: true, respBodyHex: '00 01', respBodyText: '' });
    const right = rec({ respIsBinary: true, respBodyHex: '00 02', respBodyText: '' });
    const lines = diffHttpRecords(left, right, 'response', 'body', {
      sortHeaders: false,
      lowercaseHeaders: false,
    });
    expect(lines.some((line) => line.type === 'modify' || line.type === 'remove' || line.type === 'add')).toBe(true);
    expect(lines.map((line) => line.text).join('\n')).toContain('00 01');
  });
});
