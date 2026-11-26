import { describe, expect, it } from 'vitest';
import { extractActionClauses } from '../multiClause';

describe('deterministic multi-clause act boundaries', () => {
  it('splits then/also followed by fresh action verbs while retaining before/after dependencies', () => {
    const clauses = extractActionClauses(
      'Call Ben before lunch, then email Sarah after the site visit, also invoice James',
    );
    expect(clauses.map((clause) => clause.raw.replace(/[,;]+$/, '').trim())).toEqual([
      'Call Ben before lunch',
      'then email Sarah after the site visit',
      'also invoice James',
    ]);
    expect(clauses[0].raw).toMatch(/before lunch/);
    expect(clauses[1].raw).toMatch(/after the site visit/);
  });

  it('does not split compound objects or an unmarked coordinated object list', () => {
    const clauses = extractActionClauses('Buy cable ties and markers for the van');
    expect(clauses).toHaveLength(1);
    expect(clauses[0].raw).toBe('Buy cable ties and markers for the van');
  });
});
