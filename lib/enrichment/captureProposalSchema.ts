import type { CaptureProposalItem } from '@/lib/capture/proposal';
export type CaptureProposalEnrichment = {
  /** Legacy hostile-output field: accepted for compatibility but never merged into the proposal set. */
  additionalProposals?: Array<{ summary: string; sourceText: string; reason?: string; condition?: string | null }>;
  estimateSuggestions?: Array<{ proposalId: string; estimateMins: number; confidence: number }>;
  placeSuggestions?: Array<{ proposalId: string; locationText: string; confidence: number }>;
  jobSuggestions?: Array<{ proposalId: string; jobId: string; confidence: number }>;
  taskUpdateSuggestions?: Array<{ proposalId: string; existingTaskId: string; confidence: number }>;
  titleRevisions?: Array<{ proposalId: string; summary: string }>;
};
const text = (v: unknown, max: number): v is string => typeof v === 'string' && !!v.trim() && v.length <= max;
const confidence = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0.7 && v <= 1;
export function parseCaptureProposalEnrichment(value: unknown): CaptureProposalEnrichment | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  const keys = ['additionalProposals', 'estimateSuggestions', 'placeSuggestions', 'jobSuggestions', 'taskUpdateSuggestions', 'titleRevisions'] as const;
  if (keys.some((key) => input[key] !== undefined && (!Array.isArray(input[key]) || (input[key] as unknown[]).length > 8))) return null;
  const result: CaptureProposalEnrichment = {};
  if (input.additionalProposals !== undefined) {
    const items = input.additionalProposals as unknown[];
    if (items.some((x) => !x || typeof x !== 'object' || Array.isArray(x) ||
      !text((x as Record<string, unknown>).summary, 160) || !text((x as Record<string, unknown>).sourceText, 240) ||
      ((x as Record<string, unknown>).reason !== undefined && !text((x as Record<string, unknown>).reason, 160)) ||
      ((x as Record<string, unknown>).condition !== undefined && (x as Record<string, unknown>).condition !== null && !text((x as Record<string, unknown>).condition, 160)))) return null;
    result.additionalProposals = items as CaptureProposalEnrichment['additionalProposals'];
  }
  if (input.estimateSuggestions !== undefined) {
    const items = input.estimateSuggestions as unknown[];
    if (items.some((x) => !x || typeof x !== 'object' || Array.isArray(x) ||
      !text((x as Record<string, unknown>).proposalId, 128) ||
      typeof (x as Record<string, unknown>).estimateMins !== 'number' ||
      !Number.isInteger((x as Record<string, unknown>).estimateMins) ||
      (x as Record<string, unknown>).estimateMins < 1 ||
      (x as Record<string, unknown>).estimateMins > 1440 ||
      !confidence((x as Record<string, unknown>).confidence))) return null;
    result.estimateSuggestions = items as CaptureProposalEnrichment['estimateSuggestions'];
  }
  if (input.placeSuggestions !== undefined) {
    const items = input.placeSuggestions as unknown[];
    if (items.some((x) => !x || typeof x !== 'object' || Array.isArray(x) ||
      !text((x as Record<string, unknown>).proposalId, 128) ||
      !text((x as Record<string, unknown>).locationText, 120) ||
      !confidence((x as Record<string, unknown>).confidence))) return null;
    result.placeSuggestions = items as CaptureProposalEnrichment['placeSuggestions'];
  }
  if (input.jobSuggestions !== undefined) {
    const items = input.jobSuggestions as unknown[];
    if (items.some((x) => !x || typeof x !== 'object' || Array.isArray(x) ||
      !text((x as Record<string, unknown>).proposalId, 128) || !text((x as Record<string, unknown>).jobId, 128) ||
      !confidence((x as Record<string, unknown>).confidence))) return null;
    result.jobSuggestions = items as CaptureProposalEnrichment['jobSuggestions'];
  }
  if (input.taskUpdateSuggestions !== undefined) {
    const items = input.taskUpdateSuggestions as unknown[];
    if (items.some((x) => !x || typeof x !== 'object' || Array.isArray(x) ||
      !text((x as Record<string, unknown>).proposalId, 128) || !text((x as Record<string, unknown>).existingTaskId, 128) ||
      !confidence((x as Record<string, unknown>).confidence))) return null;
    result.taskUpdateSuggestions = items as CaptureProposalEnrichment['taskUpdateSuggestions'];
  }
  if (input.titleRevisions !== undefined) {
    const items = input.titleRevisions as unknown[];
    if (items.some((x) => !x || typeof x !== 'object' || Array.isArray(x) ||
      !text((x as Record<string, unknown>).proposalId, 128) || !text((x as Record<string, unknown>).summary, 160))) return null;
    result.titleRevisions = items as CaptureProposalEnrichment['titleRevisions'];
  }
  return result;
}
export type { CaptureProposalItem };
