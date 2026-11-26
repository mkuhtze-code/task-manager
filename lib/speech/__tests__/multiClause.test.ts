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


describe('high-recall operational separators', () => {
  it('splits independent comma-led acts but keeps a job prefix attached to its first action', () => {
    expect(extractActionClauses('Call Ben, email Sarah, invoice James.').map((clause) => clause.raw.trim())).toEqual([
      'Call Ben', 'email Sarah', 'invoice James.',
    ]);
    expect(extractActionClauses('At Riverside Apartments job, call Sarah this morning.')).toHaveLength(1);
  });

  it('splits semicolon-led actions and before/after travel verbs without dropping the dependency cue', () => {
    const clauses = extractActionClauses(
      'Head to the office first before heading to site tomorrow morning; call the supplier at 11am.',
    );
    expect(clauses).toHaveLength(3);
    expect(clauses[1].raw.toLowerCase()).toContain('before heading');
    expect(clauses[2].raw.toLowerCase()).toContain('call the supplier');
  });

  it('keeps compound object lists intact across commas and conjunctions', () => {
    const clauses = extractActionClauses('Buy cable ties, markers and screws for the van.');
    expect(clauses).toHaveLength(1);
  });
});


describe('situational work frames beside independent actions', () => {
  it('splits a comma/then action after a day anchor without detaching a plain job prefix', () => {
    const clauses = extractActionClauses(
      "I'm on the tools all day today at Mellons Bay job, then call James at 2pm.",
    );
    expect(clauses).toHaveLength(2);
    expect(clauses[0].raw).toContain('all day');
    expect(clauses[1].raw.toLowerCase()).toContain('then call James'.toLowerCase());
    expect(extractActionClauses('At Riverside Apartments job, call Sarah this morning.')).toHaveLength(1);
  });

  it('splits a situational frame followed by an action through and', () => {
    const clauses = extractActionClauses('On site all morning at Harbour View and call Sarah at 10am.');
    expect(clauses).toHaveLength(2);
    expect(clauses[0].raw).toContain('all morning');
    expect(clauses[1].raw.toLowerCase()).toContain('call Sarah'.toLowerCase());
  });
});
