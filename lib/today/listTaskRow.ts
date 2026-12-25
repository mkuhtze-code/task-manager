import { LIST_TASK_MARKER } from '@/lib/speech/taskListBridge';

export type ListTaskInsertInput = {
  userId: string;
  title: string;
  orderIndex: number;
  today: string;
  jobId?: string | null;
  locationText?: string | null;
  originalInput?: string | null;
  idempotencyTaskId?: string;
};

/**
 * The row Capture writes for a real Dokkit list. A list is an ordinary task
 * marked with LIST_TASK_MARKER and placed on Today, so list lookups and Today
 * both find it at once.
 */
export function buildListTaskInsert(input: ListTaskInsertInput): Record<string, unknown> {
  return {
    ...(input.idempotencyTaskId ? { id: input.idempotencyTaskId } : {}),
    user_id: input.userId,
    text: input.title,
    estimate_mins: 0,
    due_today: false,
    surface_date: input.today,
    source: 'came_up',
    order_index: input.orderIndex,
    original_input: input.originalInput ?? input.title,
    job_id: input.jobId ?? null,
    location_text: input.locationText ?? null,
    info: LIST_TASK_MARKER,
  };
}
