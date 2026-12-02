import { describe, expect, it, vi } from 'vitest';
import { resolveCaptureProposals, type CaptureGraphContext } from '../resolve';
import { commitCaptureProposals } from '../commit';
import type { CaptureProposalItem } from '../proposal';

const proposal = (overrides: Partial<CaptureProposalItem> = {}): CaptureProposalItem => ({
  proposalId: 'p1',
  operation: 'create',
  summary: 'Call Ben about the revised quote',
  sourceText: 'Call Ben about the revised quote',
  blocked: false,
  ...overrides,
  // In these unit tests, a summary override represents the proposal's own
  // source span unless a distinct sourceText is supplied explicitly.
  sourceText: overrides.sourceText ?? overrides.summary ?? 'Call Ben about the revised quote',
});

const context = (overrides: Partial<CaptureGraphContext> = {}): CaptureGraphContext => ({
  tasks: [],
  jobs: [],
  places: [],
  ...overrides,
});

describe('resolveCaptureProposals', () => {
  it('links a unique exact job name', () => {
    const [resolved] = resolveCaptureProposals({
      rawText: 'Call Ben for Riverside Apartments',
      proposals: [proposal({ summary: 'Call Ben for Riverside Apartments' })],
      context: context({ jobs: [{ id: 'job-1', name: 'Riverside Apartments' }] }),
    });
    expect(resolved.jobId).toBe('job-1');
  });

  it('leaves two strong job matches ambiguous, even on a focused Job surface', () => {
    const [resolved] = resolveCaptureProposals({
      rawText: 'Riverside Apartments and Riverside Renovation',
      proposals: [proposal({
        summary: 'Call Ben for Riverside Apartments and Riverside Renovation',
      })],
      context: context({
        jobs: [
          { id: 'job-1', name: 'Riverside Apartments' },
          { id: 'job-2', name: 'Riverside Renovation' },
        ],
        currentJobId: 'job-1',
      }),
    });
    expect(resolved.jobId ?? null).toBeNull();
  });

  it('uses a proposal summary to disambiguate a broad source span without leaking neighbouring jobs', () => {
    const [resolved] = resolveCaptureProposals({
      rawText: 'Inspect Mellons Bay. Invoice Hobson Street. Tomorrow at Riverside Apartments.',
      proposals: [proposal({
        summary: 'Invoice Hobson Street job',
        sourceText: 'Inspect Mellons Bay. Invoice Hobson Street. Tomorrow at Riverside Apartments.',
      })],
      context: context({
        jobs: [
          { id: 'job-mellons', name: 'Mellons Bay' },
          { id: 'job-hobson', name: 'Hobson Street', aliases: ['Hobsen Street', 'Hobsen'] },
          { id: 'job-riverside', name: 'Riverside Apartments', aliases: ['Riverside'] },
        ],
      }),
    });
    expect(resolved.jobId).toBe('job-hobson');
  });

  it('uses the semantic object span when the proposal title omits the named Job', () => {
    const [resolved] = resolveCaptureProposals({
      rawText: 'Inspect Mellons Bay. Invoice Hobson Street. Tomorrow at Riverside Apartments.',
      proposals: [proposal({
        summary: 'Invoice the job',
        sourceText: 'Inspect Mellons Bay. Invoice Hobson Street. Tomorrow at Riverside Apartments.',
        legacyFields: { objectText: 'Hobson Street job' },
      })],
      context: context({
        jobs: [
          { id: 'job-mellons', name: 'Mellons Bay' },
          { id: 'job-hobson', name: 'Hobson Street' },
          { id: 'job-riverside', name: 'Riverside Apartments' },
        ],
      }),
    });
    expect(resolved.jobId).toBe('job-hobson');
  });

  it('does not guess when a broad source and proposal summary both contain multiple jobs', () => {
    const [resolved] = resolveCaptureProposals({
      rawText: 'Order materials for Hobson and Mellons.',
      proposals: [proposal({
        summary: 'Order materials for Hobson and Mellons',
        sourceText: 'Order materials for Hobson and Mellons',
      })],
      context: context({
        jobs: [
          { id: 'job-hobson', name: 'Hobson Street' },
          { id: 'job-mellons', name: 'Mellons Bay' },
        ],
      }),
    });
    expect(resolved.jobId ?? null).toBeNull();
  });

  it('replaces a valid but ungrounded prefilled Job ID with the locally supported Job', () => {
    const [resolved] = resolveCaptureProposals({
      rawText: 'Invoice Hobson Street',
      proposals: [proposal({
        summary: 'Invoice Hobson Street',
        sourceText: 'Invoice Hobson Street',
        jobId: 'job-mellons',
      })],
      context: context({
        jobs: [
          { id: 'job-mellons', name: 'Mellons Bay' },
          { id: 'job-hobson', name: 'Hobson Street' },
        ],
      }),
    });
    expect(resolved.jobId).toBe('job-hobson');
  });

  it('prefers the proposal summary over a neighbouring semantic Job link in a broad source span', () => {
    const [resolved] = resolveCaptureProposals({
      rawText: 'Inspect Mellons Bay. Invoice Hobson Street.',
      proposals: [proposal({
        summary: 'Invoice Hobson Street job',
        sourceText: 'Inspect Mellons Bay. Invoice Hobson Street.',
        jobId: 'job-mellons',
        legacyFields: {
          entityLinks: [{ kind: 'job', entityId: 'job-mellons', matchedSpan: 'Mellons Bay' }],
        },
      })],
      context: context({ jobs: [
        { id: 'job-mellons', name: 'Mellons Bay' },
        { id: 'job-hobson', name: 'Hobson Street' },
      ] }),
    });
    expect(resolved.jobId).toBe('job-hobson');
  });

  it('materializes an explicit null and ambiguity marker for a multi-Job act', () => {
    const [resolved] = resolveCaptureProposals({
      rawText: 'Order materials for Hobson and Mellons.',
      proposals: [proposal({
        summary: 'Order materials for Hobson and Mellons',
        sourceText: 'Order materials for Hobson and Mellons',
      })],
      context: context({
        jobs: [
          { id: 'job-hobson', name: 'Hobson Street' },
          { id: 'job-mellons', name: 'Mellons Bay' },
        ],
        currentJobId: 'job-hobson',
      }),
    });
    expect(resolved.jobId).toBeNull();
    expect(resolved.legacyFields?.jobResolutionAmbiguous).toBe(true);
  });

  it('links a unique fuzzy job-name match without weakening ambiguous matches', () => {
    const [resolved] = resolveCaptureProposals({
      rawText: 'Call Ben for Riverside Apartmants',
      proposals: [proposal({ summary: 'Call Ben for Riverside Apartmants', sourceText: 'Call Ben for Riverside Apartmants' })],
      context: context({ jobs: [{ id: 'job-riverside', name: 'Riverside Apartments' }] }),
    });
    expect(resolved.jobId).toBe('job-riverside');

    const [ambiguous] = resolveCaptureProposals({
      rawText: 'Call Ben for Riverside Apartmants',
      proposals: [proposal({ summary: 'Call Ben for Riverside Apartmants', sourceText: 'Call Ben for Riverside Apartmants' })],
      context: context({ jobs: [
        { id: 'job-a', name: 'Riverside Apartments' },
        { id: 'job-b', name: 'Riverside Apartmants' },
      ] }),
    });
    expect(ambiguous.jobId ?? null).toBeNull();
  });

  it('prefers the proposal source Job over a stale neighbouring object span', () => {
    const [resolved] = resolveCaptureProposals({
      rawText: 'Invoice Hobson Street. Tomorrow I am on tools all day at Riverside Apartments.',
      proposals: [proposal({
        summary: 'Be on tools all day tomorrow at Riverside Apartments',
        sourceText: 'Tomorrow I am on tools all day at Riverside Apartments',
        legacyFields: { objectText: 'Hobson Street job' },
      })],
      context: context({ jobs: [
        { id: 'job-hobson', name: 'Hobson Street' },
        { id: 'job-riverside', name: 'Riverside Apartments' },
      ] }),
    });
    expect(resolved.jobId).toBe('job-riverside');
  });

  it('does not assign a clipped single-Job span when the full utterance names multiple Jobs', () => {
    const [resolved] = resolveCaptureProposals({
      rawText: 'Order brackets for Hobson and also Mellons if they are short',
      proposals: [proposal({
        summary: 'Order brackets, flashings, cable ties, markers and screws',
        sourceText: 'Order brackets, flashings, cable ties, markers and screws for Hobson',
      })],
      context: context({ jobs: [
        { id: 'job-hobson', name: 'Hobson Street' },
        { id: 'job-mellons', name: 'Mellons Bay' },
      ] }),
    });
    expect(resolved.jobId).toBeNull();
    expect(resolved.legacyFields?.jobResolutionAmbiguous).toBe(true);
  });

  it('leaves an act unassigned when it mentions two jobs by shortened names', () => {
    const [resolved] = resolveCaptureProposals({
      rawText: 'Order brackets for Hobson and also Mellons if they are short',
      proposals: [proposal({
        summary: 'Order brackets for Hobson and also Mellons if they are short',
      })],
      context: context({
        jobs: [
          { id: 'job-hobson', name: 'Hobson Street', aliases: ['Hobsen Street', 'Hobsen'] },
          { id: 'job-mellons', name: 'Mellons Bay' },
        ],
      }),
    });
    expect(resolved.jobId ?? null).toBeNull();
  });

  it('links a unique fuzzy saved-place phrase and leaves unmatched places editable', () => {
    const [resolved] = resolveCaptureProposals({
      rawText: 'Drive to Hobson Strret tomorrow',
      proposals: [proposal({ summary: 'Drive to Hobson Strret', sourceText: 'Drive to Hobson Strret tomorrow' })],
      context: context({ places: [{ id: 'place-hobson', name: 'Hobson Street' }] }),
    });
    expect(resolved.locationText).toBe('Hobson Street');
  });

  it('promotes a unique open near-duplicate to update', () => {
    const [resolved] = resolveCaptureProposals({
      rawText: 'Call Ben about the revised quote',
      proposals: [proposal()],
      context: context({
        tasks: [{
          id: 'task-1',
          text: 'Call Ben about revised quote tomorrow',
          status: 'pending',
        }],
      }),
    });
    expect(resolved).toMatchObject({ operation: 'update', existingTaskId: 'task-1' });
  });

  it('does not update a done task', () => {
    const [resolved] = resolveCaptureProposals({
      rawText: 'Call Ben about the revised quote',
      proposals: [proposal()],
      context: context({
        tasks: [{
          id: 'task-done',
          text: 'Call Ben about the revised quote',
          status: 'done',
        }],
      }),
    });
    expect(resolved.operation).toBe('create');
    expect(resolved.existingTaskId).toBeUndefined();
  });

  it('resolves a unique saved place label or keyword', () => {
    const [resolved] = resolveCaptureProposals({
      rawText: 'Meet the supplier at North Gate',
      proposals: [proposal({
        summary: 'Meet the supplier at North Gate',
        sourceText: 'Meet the supplier at North Gate',
      })],
      context: context({
        places: [{ id: 'place-1', name: 'North Gate', keywords: ['north entrance'] }],
      }),
    });
    expect(resolved.locationText).toBe('North Gate');
  });

  it('leaves a no-match create proposal unchanged', () => {
    const original = proposal();
    const [resolved] = resolveCaptureProposals({
      rawText: original.summary,
      proposals: [original],
      context: context(),
    });
    expect(resolved).toEqual(original);
  });

  it('preserves proposal order and cardinality', () => {
    const proposals = [
      proposal({ proposalId: 'first', summary: 'Call Ben' }),
      proposal({ proposalId: 'second', summary: 'Email Sarah' }),
    ];
    const resolved = resolveCaptureProposals({
      rawText: 'Call Ben and email Sarah',
      proposals,
      context: context(),
    });
    expect(resolved.map((item) => item.proposalId)).toEqual(['first', 'second']);
    expect(resolved).toHaveLength(proposals.length);
  });

  it('retains blocked proposals without resolving or dropping them', () => {
    const blocked = proposal({ blocked: true, blockReason: 'Needs confirmation' });
    const [resolved] = resolveCaptureProposals({
      rawText: blocked.summary,
      proposals: [blocked],
      context: context({ jobs: [{ id: 'job-1', name: 'Call Ben about the revised quote' }] }),
    });
    expect(resolved).toMatchObject({ blocked: true, operation: 'create' });
    expect(resolved.jobId).toBeUndefined();
  });

  it('resolves each job locally without sibling jobs contaminating unrelated proposals', () => {
    const rawText = [
      'Order 20 roofing screws for Glade Place on Friday.',
      'Pick up sample flashing from Bunnings Albany at 2pm today for Zelo.',
      'Email Priya the test quote by 5pm Thursday.',
      'Call Sam about the gutter measurements for Munstead Place next Monday.',
    ].join('\n');
    const [glade, zelo, email, munstead] = resolveCaptureProposals({
      rawText,
      proposals: [
        proposal({
          proposalId: 'glade',
          summary: 'Order 20 roofing screws for Glade Place',
          sourceText: 'Order 20 roofing screws for Glade Place on Friday.',
        }),
        proposal({
          proposalId: 'zelo',
          summary: 'Pick up sample flashing from Bunnings Albany for Zelo',
          sourceText: 'Pick up sample flashing from Bunnings Albany at 2pm today for Zelo.',
        }),
        proposal({
          proposalId: 'email',
          summary: 'Email Priya the test quote',
          sourceText: 'Email Priya the test quote by 5pm Thursday.',
        }),
        proposal({
          proposalId: 'munstead',
          summary: 'Call Sam about the gutter measurements for Munstead Place',
          sourceText: 'Call Sam about the gutter measurements for Munstead Place next Monday.',
        }),
      ],
      context: context({
        jobs: [
          { id: 'job-glade', name: 'Glade Place', aliases: ['11 Glade Place, Birkenhead, Auckland'] },
          { id: 'job-zelo', name: 'Zelo', aliases: ['81 Small Road, Silverdale'] },
          { id: 'job-munstead', name: 'Munstead Place', aliases: ['12 Munstead Place, Hillcrest, Auckland'] },
        ],
      }),
    });

    expect(glade.jobId).toBe('job-glade');
    expect(zelo.jobId).toBe('job-zelo');
    expect(email.jobId ?? null).toBeNull();
    expect(email.legacyFields?.jobResolutionAmbiguous).not.toBe(true);
    expect(munstead.jobId).toBe('job-munstead');
  });

  it('passes resolved job and update target through the existing commit executor', async () => {
    const write = vi.fn().mockResolvedValue('task-updated');
    const [resolved] = resolveCaptureProposals({
      rawText: 'Call Ben about revised quote for Riverside Apartments',
      proposals: [proposal({
        summary: 'Call Ben about revised quote for Riverside Apartments',
      })],
      context: context({
        jobs: [{ id: 'job-1', name: 'Riverside Apartments' }],
        tasks: [{
          id: 'task-1',
          text: 'Call Ben about revised quote for Riverside Apartments',
          status: 'pending',
          jobId: 'job-1',
        }],
      }),
    });

    await commitCaptureProposals({
      rawText: 'Call Ben about revised quote for Riverside Apartments',
      proposals: [resolved],
      write,
      context: { supportsUpdates: true },
    });

    expect(write).toHaveBeenCalledWith(expect.objectContaining({
      jobId: 'job-1',
      updateTaskId: 'task-1',
    }));
  });
});
