import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { describe, expect, it } from 'vitest';
import { interpretCapture } from '@/lib/capture/interpret';
import type { CaptureProposalItem } from '@/lib/capture/proposal';

/**
 * Capture scorecard — diagnostic only.
 *
 * It reports what the deterministic compiler does on the development corpus.
 * Draft labels are not gold truth, so this test never asserts an accuracy
 * threshold. It prints one stable JSON record plus a short markdown table so a
 * reviewer can compare commits and see the denominators.
 */

type CorpusRecord = {
  id: string;
  family_id: string;
  utterance: string;
  locale: string;
  split: 'development' | 'validation' | 'held_out';
  domains: string[];
  capabilities: string[];
  difficulty: string;
  expected: {
    interaction_mode: 'act' | 'preserve' | 'answer' | 'clarify' | 'no_op' | 'list_change';
    semantic_acts: Array<{
      act_type: string;
      predicate: string;
      polarity: string;
      modality: string;
      arguments: Array<{ role: string; value: string }>;
    }>;
    rationale: string;
  };
  annotation: {
    review_status: 'draft' | 'reviewed' | 'needs_revision' | 'rejected';
    review_note: string;
    reviewer?: string;
  };
};

type GroupScore = {
  cases: number;
  actCases: number;
  actHit: number;
  boundaryCases: number;
  falseTask: number;
  anchorChecks: number;
  anchorHit: number;
};

type CaseRow = {
  id: string;
  expected: CorpusRecord['expected']['interaction_mode'];
  typedMode: 'task' | 'blocked' | 'none';
  speechMode: 'task' | 'blocked' | 'none';
  typedActions: number;
  speechActions: number;
  parity: boolean;
  anchorChecks: number;
  anchorHit: number;
  expectedActs: number;
  coveredActs: number;
  typedLatencyMs: number;
};

const TODAY = '2026-10-09';
const MEASURED_PASSES = 3;

function loadDevelopmentCorpus(): CorpusRecord[] {
  const directory = join(process.cwd(), 'data/intelligence-corpus/examples');
  const files = readdirSync(directory).filter((file) => file.endsWith('.jsonl')).sort();
  const records = files.flatMap((file) =>
    readFileSync(join(directory, file), 'utf8')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith('#'))
      .map((line, index) => {
        try {
          return JSON.parse(line) as CorpusRecord;
        } catch (error) {
          throw new Error(`${file}:${index + 1}: invalid JSON: ${String(error)}`);
        }
      })
  );
  // Routine runs never score validation or held-out records.
  return records.filter((record) => record.split === 'development');
}

function normalise(value: string): string {
  return value
    .normalize('NFKC')
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function actionable(proposal: CaptureProposalItem): boolean {
  return !proposal.blocked && proposal.operation !== 'link' && Boolean(proposal.summary.trim());
}

function observedMode(proposals: CaptureProposalItem[]): 'task' | 'blocked' | 'none' {
  if (proposals.some(actionable)) return 'task';
  return proposals.length > 0 ? 'blocked' : 'none';
}

function actionSummaries(proposals: CaptureProposalItem[]): string[] {
  return proposals
    .filter(actionable)
    .map((proposal) => normalise(proposal.summary))
    .sort();
}

function proposalEvidence(proposals: CaptureProposalItem[]): string {
  return normalise(
    proposals
      .map((proposal) => `${proposal.summary} ${proposal.sourceText ?? ''}`)
      .join(' ')
  );
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[index];
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function emptyGroup(): GroupScore {
  return {
    cases: 0,
    actCases: 0,
    actHit: 0,
    boundaryCases: 0,
    falseTask: 0,
    anchorChecks: 0,
    anchorHit: 0,
  };
}

function addToGroup(group: GroupScore, row: CaseRow): void {
  group.cases += 1;
  if (row.expected === 'act') {
    group.actCases += 1;
    if (row.typedMode === 'task') group.actHit += 1;
    group.anchorChecks += row.anchorChecks;
    group.anchorHit += row.anchorHit;
  }
  if (
    row.expected === 'preserve' ||
    row.expected === 'no_op' ||
    row.expected === 'list_change'
  ) {
    group.boundaryCases += 1;
    if (row.typedMode === 'task') group.falseTask += 1;
  }
}

function rate(hit: number, total: number): number | null {
  return total > 0 ? round(hit / total) : null;
}

function formatRate(hit: number, total: number): string {
  if (total === 0) return 'n/a';
  return `${hit}/${total} (${Math.round((hit / total) * 1000) / 10}%)`;
}

function groupTable(title: string, groups: Record<string, GroupScore>): string[] {
  const lines = [
    '',
    `### ${title}`,
    '',
    '| Group | Cases | Act recall | False task | Anchor recall |',
    '|---|---:|---:|---:|---:|',
  ];
  for (const [name, group] of Object.entries(groups)) {
    lines.push(
      `| ${name} | ${group.cases} | ${formatRate(group.actHit, group.actCases)} | ` +
        `${formatRate(group.falseTask, group.boundaryCases)} | ` +
        `${formatRate(group.anchorHit, group.anchorChecks)} |`
    );
  }
  return lines;
}

describe('Capture scorecard — development corpus (diagnostic only)', () => {
  it('reports act recall, boundary safety, anchors, parity and compiler latency with denominators', () => {
    const records = loadDevelopmentCorpus();
    expect(records.length).toBeGreaterThan(0);

    // Warm up once so the reported latency is not dominated by first-call JIT.
    for (const record of records) {
      interpretCapture({ text: record.utterance, source: 'text', todayIso: TODAY });
    }

    const rows: CaseRow[] = [];
    const latencies: number[] = [];
    const byDomain: Record<string, GroupScore> = {};
    const byCapability: Record<string, GroupScore> = {};

    for (const record of records) {
      const typedStart = performance.now();
      const typed = interpretCapture({
        text: record.utterance,
        source: 'text',
        todayIso: TODAY,
      }).proposals;
      const typedLatency = performance.now() - typedStart;

      const speech = interpretCapture({
        text: record.utterance,
        source: 'speech_transcript',
        todayIso: TODAY,
      }).proposals;

      for (let pass = 0; pass < MEASURED_PASSES; pass += 1) {
        const start = performance.now();
        interpretCapture({ text: record.utterance, source: 'text', todayIso: TODAY });
        latencies.push(performance.now() - start);
      }

      const evidence = proposalEvidence(typed);
      let anchorChecks = 0;
      let anchorHit = 0;
      if (record.expected.interaction_mode === 'act') {
        for (const act of record.expected.semantic_acts) {
          for (const argument of act.arguments ?? []) {
            const value = normalise(argument.value);
            if (!value) continue;
            anchorChecks += 1;
            if (evidence.includes(value)) anchorHit += 1;
          }
        }
      }

      const typedSummaries = actionSummaries(typed);
      const speechSummaries = actionSummaries(speech);
      // Count proxy for per-act coverage: a case with three requested work
      // acts needs three usable proposals. Roles are not matched here, so a
      // covered act may still bind the wrong argument.
      const expectedActs = record.expected.semantic_acts.filter(
        (act) =>
          act.act_type === 'action' &&
          act.polarity !== 'negative' &&
          act.modality !== 'prohibited'
      ).length;
      const coveredActs = Math.min(typedSummaries.length, expectedActs);
      const row: CaseRow = {
        id: record.id,
        expected: record.expected.interaction_mode,
        typedMode: observedMode(typed),
        speechMode: observedMode(speech),
        typedActions: typedSummaries.length,
        speechActions: speechSummaries.length,
        parity:
          typedSummaries.length === speechSummaries.length &&
          typedSummaries.every((summary, index) => summary === speechSummaries[index]),
        anchorChecks,
        anchorHit,
        expectedActs,
        coveredActs,
        typedLatencyMs: typedLatency,
      };
      rows.push(row);

      for (const domain of record.domains) {
        byDomain[domain] ??= emptyGroup();
        addToGroup(byDomain[domain], row);
      }
      for (const capability of record.capabilities) {
        byCapability[capability] ??= emptyGroup();
        addToGroup(byCapability[capability], row);
      }
    }

    const sortedDomains = Object.fromEntries(
      Object.entries(byDomain).sort(([a], [b]) => a.localeCompare(b))
    );
    const sortedCapabilities = Object.fromEntries(
      Object.entries(byCapability).sort(([a], [b]) => a.localeCompare(b))
    );

    const actCases = rows.filter((row) => row.expected === 'act');
    const boundaryCases = rows.filter(
      (row) =>
        row.expected === 'preserve' ||
        row.expected === 'no_op' ||
        row.expected === 'list_change'
    );
    const listChangeCases = rows.filter((row) => row.expected === 'list_change');
    const anchorChecks = rows.reduce((sum, row) => sum + row.anchorChecks, 0);
    const anchorHit = rows.reduce((sum, row) => sum + row.anchorHit, 0);
    const expectedActs = actCases.reduce((sum, row) => sum + row.expectedActs, 0);
    const coveredActs = actCases.reduce((sum, row) => sum + row.coveredActs, 0);
    const statusCounts = records.reduce<Record<string, number>>((counts, record) => {
      counts[record.annotation.review_status] =
        (counts[record.annotation.review_status] ?? 0) + 1;
      return counts;
    }, {});

    const summary = {
      benchmark: 'capture-scorecard-v1',
      purpose: 'diagnostic trend only; draft labels are not gold truth or a release gate',
      corpus: {
        records: records.length,
        development: records.filter((record) => record.split === 'development').length,
        validation: records.filter((record) => record.split === 'validation').length,
        heldOut: records.filter((record) => record.split === 'held_out').length,
        annotationStatus: statusCounts,
      },
      paths: ['typed text', 'fixed transcript labelled speech_transcript'],
      scope: 'deterministic compiler only; acoustic ASR, microphone capture and review UI are not measured',
      metrics: {
        actRecall: { hit: actCases.filter((row) => row.typedMode === 'task').length, total: actCases.length, rate: rate(actCases.filter((row) => row.typedMode === 'task').length, actCases.length) },
        falseTaskOnBoundary: { hit: boundaryCases.filter((row) => row.typedMode === 'task').length, total: boundaryCases.length, rate: rate(boundaryCases.filter((row) => row.typedMode === 'task').length, boundaryCases.length) },
        anchorRecall: { hit: anchorHit, total: anchorChecks, rate: rate(anchorHit, anchorChecks) },
        perActRecall: {
          hit: coveredActs,
          total: expectedActs,
          rate: rate(coveredActs, expectedActs),
          note: 'count proxy: usable proposals capped by expected requested work acts; argument roles are not matched',
        },
        listChangeNoTask: {
          hit: listChangeCases.filter((row) => row.typedMode !== 'task').length,
          total: listChangeCases.length,
          rate: rate(listChangeCases.filter((row) => row.typedMode !== 'task').length, listChangeCases.length),
          note: 'a task proposal for a list change is wrong; the typed compiler does not expose the list intent, so routing to the list is not confirmed here',
        },
        speechTypedParity: { hit: rows.filter((row) => row.parity).length, total: rows.length, rate: rate(rows.filter((row) => row.parity).length, rows.length) },
        typedSpeechModeDisagreements: rows.filter((row) => row.typedMode !== row.speechMode).map((row) => row.id),
        latencyMs: {
          samples: latencies.length,
          p50: round(percentile(latencies, 0.5)),
          p95: round(percentile(latencies, 0.95)),
          max: round(Math.max(...latencies)),
          note: 'in-process compiler time on CI hardware; excludes ASR, network and rendering',
        },
      },
      byDomain: sortedDomains,
      byCapability: sortedCapabilities,
      cases: rows.map((row) => ({
        id: row.id,
        expected: row.expected,
        typedMode: row.typedMode,
        speechMode: row.speechMode,
        typedActions: row.typedActions,
        speechActions: row.speechActions,
        parity: row.parity,
        anchorChecks: row.anchorChecks,
        anchorHit: row.anchorHit,
        expectedActs: row.expectedActs,
        coveredActs: row.coveredActs,
      })),
    };

    const markdown = [
      '',
      '## Capture scorecard (development corpus, diagnostic only)',
      '',
      `Records: ${records.length} development, ${summary.corpus.validation} validation, ${summary.corpus.heldOut} held-out.`,
      `Annotation status: ${Object.entries(statusCounts).map(([status, count]) => `${status}=${count}`).join(', ')}.`,
      `Act recall: ${formatRate(summary.metrics.actRecall.hit, summary.metrics.actRecall.total)}.`,
      `False task on preserve/no_op/list_change: ${formatRate(summary.metrics.falseTaskOnBoundary.hit, summary.metrics.falseTaskOnBoundary.total)}.`,
      `List change without a task proposal: ${formatRate(summary.metrics.listChangeNoTask.hit, summary.metrics.listChangeNoTask.total)}.`,
      `Anchor recall: ${formatRate(summary.metrics.anchorRecall.hit, summary.metrics.anchorRecall.total)}.`,
      `Per-act recall (count proxy): ${formatRate(summary.metrics.perActRecall.hit, summary.metrics.perActRecall.total)}.`,
      `Speech/typed parity: ${formatRate(summary.metrics.speechTypedParity.hit, summary.metrics.speechTypedParity.total)}.`,
      `Compiler latency: p50=${summary.metrics.latencyMs.p50}ms, p95=${summary.metrics.latencyMs.p95}ms, max=${summary.metrics.latencyMs.max}ms.`,
      ...groupTable('By domain', sortedDomains),
      ...groupTable('By capability', sortedCapabilities),
      '',
      'Draft labels are candidate evidence only. Do not report these rates as gold accuracy.',
    ].join('\n');

    console.info('\nCAPTURE_SCORECARD=' + JSON.stringify(summary));
    console.info(markdown);

    // Structural guarantees only. Accuracy is deliberately not asserted here.
    expect(rows).toHaveLength(records.length);
    expect(rows.every((row) => row.typedMode && row.speechMode)).toBe(true);
    expect(latencies.length).toBe(records.length * MEASURED_PASSES);
    expect(latencies.every((value) => Number.isFinite(value) && value >= 0)).toBe(true);
  });
});
