import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const page = readFileSync(join(process.cwd(), 'components/today/TodayPage.tsx'), 'utf8');

describe('Today first-load bundle contract', () => {
  it('keeps closed overlay sheets out of the static import graph', () => {
    for (const staticImport of [
      "import { CaptureSheet } from '@/components/CaptureSheet';",
      "import { TaskDetailSheet } from '@/components/TaskDetailSheet';",
      "import { EmailDropReviewSheet, type EmailMeetingSeed, type EmailJobSeed } from '@/components/EmailDropReviewSheet';",
      "import { NewMeetingSheet, type NewMeetingPayload } from '@/components/MeetingSheets';",
      "import { NewJobSheet } from '@/components/JobSheets';",
      "import { RealityCheckSheet } from '@/components/RealityCheckSheet';",
      "import { CompletionDurationPrompt, shouldAskCompletionDuration } from '@/components/today/CompletionDurationPrompt';",
      "import MapView from '@/components/MapView';",
      "import SelectedDayView from '@/components/today/SelectedDayView';",
    ]) {
      expect(page).not.toContain(staticImport);
    }
    for (const dynamicImport of [
      "import('@/components/CaptureSheet')",
      "import('@/components/TaskDetailSheet')",
      "import('@/components/EmailDropReviewSheet')",
      "import('@/components/MeetingSheets')",
      "import('@/components/JobSheets')",
      "import('@/components/RealityCheckSheet')",
      "import('@/components/today/CompletionDurationPrompt')",
      "import('@/components/MapView')",
      "import('@/components/today/SelectedDayView')",
    ]) {
      expect(page).toContain(dynamicImport);
    }
  });
});
