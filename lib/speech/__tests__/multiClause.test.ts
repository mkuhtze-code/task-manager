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
    expect(clauses).toHaveLength(2);
    expect(clauses[0].raw.toLowerCase()).toContain('before heading');
    expect(clauses[1].raw.toLowerCase()).toContain('call the supplier');
  });

  it('splits a new action introduced by “oh and”', () => {
    expect(extractActionClauses('Get the car serviced, send Sarah the update, oh and pick up groceries on your way home.').map((clause) => clause.raw.trim())).toEqual([
      'Get the car serviced',
      'send Sarah the update',
      'pick up groceries on your way home.',
    ]);
  });

  it('keeps compound object lists intact across commas and conjunctions', () => {
    const clauses = extractActionClauses('Buy cable ties, markers and screws for the van.');
    expect(clauses).toHaveLength(1);
  })
  
  it('splits repeated coordinated imperatives without splitting compound objects', () => {
    expect(extractActionClauses('Call Ben and email Sarah and invoice James.').map((clause) => clause.raw.trim())).toEqual([
      'Call Ben', 'email Sarah', 'invoice James.',
    ]);
    expect(extractActionClauses('Buy cable ties and markers for the van.')).toHaveLength(1);
  });

  it('keeps before/after travel dependencies as distinct action spans', () => {
    expect(extractActionClauses('Call Jordan before heading to Mellons Bay.').map((clause) => clause.raw.trim())).toEqual([
      'Call Jordan', 'before heading to Mellons Bay.',
    ]);
    expect(extractActionClauses('Email Sarah after driving to Harbour View.').map((clause) => clause.raw.trim())).toEqual([
      'Email Sarah', 'after driving to Harbour View.',
    ]);
  });;
});


describe('adversarial polarity and commitment boundaries', () => {
  it('isolates negated, already-completed and speculative siblings from committed acts', () => {
    expect(extractActionClauses("Call Ben tomorrow, don't call Sarah, invoice James Friday.").map((x) => x.raw.trim())).toEqual([
      'Call Ben tomorrow', "don't call Sarah", 'invoice James Friday.',
    ]);
    expect(extractActionClauses('Email the supplier today, I already called Ben, order the replacement tomorrow.').map((x) => x.raw.trim())).toEqual([
      'Email the supplier today', 'I already called Ben', 'order the replacement tomorrow.',
    ]);
    expect(extractActionClauses('Call Ben at 10am, maybe email Sarah later, invoice James by Friday.')).toHaveLength(3);
  });

  it('keeps a 6-act paragraph split at every new commitment', () => {
    expect(extractActionClauses(
      'Call Ben, email Sarah, invoice James, book the plumber, order fittings, send the quote.',
    )).toHaveLength(6);
  });
});
