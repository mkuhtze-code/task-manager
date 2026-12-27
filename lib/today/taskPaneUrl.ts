/**
 * URL contract for the desktop Today task detail pane.
 *
 * The pane is deep-linkable with `?task=<id>&open=1`, so a refresh restores it
 * and the browser Back button closes it. A plain `?task=<id>` keeps its older
 * meaning (scroll the row into view) and does not open the pane.
 */

export const TASK_PANE_TASK_PARAM = 'task';
export const TASK_PANE_OPEN_PARAM = 'open';

export function readOpenTaskId(search: string): string | null {
  const params = new URLSearchParams(search);
  const id = params.get(TASK_PANE_TASK_PARAM);
  if (!id) return null;
  if (params.get(TASK_PANE_OPEN_PARAM) !== '1') return null;
  return id;
}

export function setTaskPaneInUrl(href: string, taskId: string | null): string {
  const url = new URL(href);
  if (taskId) {
    url.searchParams.set(TASK_PANE_TASK_PARAM, taskId);
    url.searchParams.set(TASK_PANE_OPEN_PARAM, '1');
  } else if (url.searchParams.get(TASK_PANE_OPEN_PARAM) === '1') {
    url.searchParams.delete(TASK_PANE_TASK_PARAM);
    url.searchParams.delete(TASK_PANE_OPEN_PARAM);
  }
  return `${url.pathname}${url.search}${url.hash}`;
}
