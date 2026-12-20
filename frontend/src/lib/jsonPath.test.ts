import { describe, expect, it } from 'vitest';
import { queryJsonPath } from './jsonPath';

const sample = {
  data: {
    items: [
      { id: 1, active: true },
      { id: 2, active: false },
    ],
  },
};

describe('queryJsonPath', () => {
  it('reads dotted paths and indexes', () => {
    expect(queryJsonPath(sample, '$.data.items[0].id')).toBe(1);
  });

  it('supports wildcards and filters', () => {
    expect(queryJsonPath(sample, '$.data.items[*].id')).toEqual([1, 2]);
    expect(queryJsonPath(sample, "$.data.items[?(@.id==2)]")).toEqual([{ id: 2, active: false }]);
  });
});
