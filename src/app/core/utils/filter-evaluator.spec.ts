import { describe, expect, it } from 'vitest';
import { evaluateCriteria } from './filter-evaluator';
import { FilterCriterion, SortCriterion } from '@core/models/crm.models';

interface Row {
  id: string;
  name: string;
  amount: number;
  closeDate: string;
  owner?: { name: string };
  note?: string;
}

const rows: Row[] = [
  { id: '1', name: 'Acme rollout', amount: 5000, closeDate: '2026-03-01', owner: { name: 'Ada' }, note: '' },
  { id: '2', name: 'Globex renewal', amount: 12000, closeDate: '2026-01-15', owner: { name: 'Bob' } },
  { id: '3', name: 'Initech pilot', amount: 800, closeDate: '2026-02-20', owner: { name: 'Ada' }, note: 'urgent' },
];

describe('evaluateCriteria — search', () => {
  it('matches case-insensitively across any of the search fields (OR)', () => {
    const result = evaluateCriteria(rows, [], [], { term: 'ACME', fields: ['name', 'note'] });
    expect(result.map((r) => r.id)).toEqual(['1']);
  });

  it('matches on a secondary search field', () => {
    const result = evaluateCriteria(rows, [], [], { term: 'urgent', fields: ['name', 'note'] });
    expect(result.map((r) => r.id)).toEqual(['3']);
  });

  it('ignores blank terms and empty field lists', () => {
    expect(evaluateCriteria(rows, [], [], { term: '   ', fields: ['name'] })).toHaveLength(3);
    expect(evaluateCriteria(rows, [], [], { term: 'acme', fields: [] })).toHaveLength(3);
  });
});

describe('evaluateCriteria — filters', () => {
  it('equals / contains / greaterThan / lessThan', () => {
    const eq: FilterCriterion[] = [{ field: 'owner.name', operator: 'equals', value: 'Ada' }];
    expect(evaluateCriteria(rows, eq, []).map((r) => r.id)).toEqual(['1', '3']);

    const contains: FilterCriterion[] = [{ field: 'name', operator: 'contains', value: 'lobex' }];
    expect(evaluateCriteria(rows, contains, []).map((r) => r.id)).toEqual(['2']);

    const gt: FilterCriterion[] = [{ field: 'amount', operator: 'greaterThan', value: 5000 }];
    expect(evaluateCriteria(rows, gt, []).map((r) => r.id)).toEqual(['2']);

    const lt: FilterCriterion[] = [{ field: 'amount', operator: 'lessThan', value: 5000 }];
    expect(evaluateCriteria(rows, lt, []).map((r) => r.id)).toEqual(['3']);
  });

  it('in / isEmpty / isNotEmpty', () => {
    const inFilter: FilterCriterion[] = [{ field: 'id', operator: 'in', value: ['1', '3'] }];
    expect(evaluateCriteria(rows, inFilter, []).map((r) => r.id)).toEqual(['1', '3']);

    const empty: FilterCriterion[] = [{ field: 'note', operator: 'isEmpty' }];
    expect(evaluateCriteria(rows, empty, []).map((r) => r.id)).toEqual(['1', '2']);

    const notEmpty: FilterCriterion[] = [{ field: 'note', operator: 'isNotEmpty' }];
    expect(evaluateCriteria(rows, notEmpty, []).map((r) => r.id)).toEqual(['3']);
  });

  it('combines multiple criteria with AND', () => {
    const filters: FilterCriterion[] = [
      { field: 'owner.name', operator: 'equals', value: 'Ada' },
      { field: 'amount', operator: 'greaterThan', value: 1000 },
    ];
    expect(evaluateCriteria(rows, filters, []).map((r) => r.id)).toEqual(['1']);
  });

  it('compares ISO dates numerically, not lexicographically', () => {
    const filters: FilterCriterion[] = [{ field: 'closeDate', operator: 'lessThan', value: '2026-02-01' }];
    expect(evaluateCriteria(rows, filters, []).map((r) => r.id)).toEqual(['2']);
  });

  it('refuses prototype-chain paths: a poisoned criterion matches nothing', () => {
    for (const field of ['__proto__', 'constructor', 'owner.__proto__', 'constructor.prototype']) {
      const filters: FilterCriterion[] = [{ field, operator: 'isNotEmpty' }];
      expect(evaluateCriteria(rows, filters, [])).toEqual([]);
    }
  });

  it('does not mutate the input array', () => {
    const input = [...rows];
    evaluateCriteria(input, [{ field: 'amount', operator: 'greaterThan', value: 0 }], [
      { field: 'amount', direction: 'desc' },
    ]);
    expect(input).toEqual(rows);
  });
});

describe('evaluateCriteria — sorting', () => {
  it('sorts ascending and descending by numeric field', () => {
    const asc: SortCriterion[] = [{ field: 'amount', direction: 'asc' }];
    expect(evaluateCriteria(rows, [], asc).map((r) => r.id)).toEqual(['3', '1', '2']);
    const desc: SortCriterion[] = [{ field: 'amount', direction: 'desc' }];
    expect(evaluateCriteria(rows, [], desc).map((r) => r.id)).toEqual(['2', '1', '3']);
  });

  it('sorts ISO dates chronologically', () => {
    const sorts: SortCriterion[] = [{ field: 'closeDate', direction: 'asc' }];
    expect(evaluateCriteria(rows, [], sorts).map((r) => r.id)).toEqual(['2', '3', '1']);
  });
});
