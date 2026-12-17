'use client';

/**
 * Development-only harness for the real Capture sheet.
 *
 * It mounts the shipped component with a stub writer, so a rambling day dump
 * can be checked end to end without an account. Never rendered in production.
 */
import { useState } from 'react';
import { notFound } from 'next/navigation';
import { CaptureSheet } from '@/components/CaptureSheet';
import type { CaptureCommitOverrides } from '@/lib/capture/commit';
import type { Job } from '@/lib/jobTypes';
import type { TaskListOps } from '@/lib/speech/taskListBridge';

export default function CapturePreviewPage() {
  if (process.env.NODE_ENV === 'production') notFound();
  return <CapturePreview />;
}

type WrittenTask = {
  text: string;
  surfaceDate: string | null;
  dueDate: string | null;
  intendedTime: string | null;
  jobId: string | null;
};

function CapturePreview() {
  const [taskText, setTaskText] = useState('');
  const [taskTime, setTaskTime] = useState('');
  const [captureLocation, setCaptureLocation] = useState('');
  const [captureLocationCoords, setCaptureLocationCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [manualLocationToggle, setManualLocationToggle] = useState(false);
  const [showReminderField, setShowReminderField] = useState(false);
  const [captureSurfaceDate, setCaptureSurfaceDate] = useState('2026-12-14');
  const [captureJobId, setCaptureJobId] = useState<string | null>(null);
  const [written, setWritten] = useState<WrittenTask[]>([]);
  const [subtasks, setSubtasks] = useState<Array<{ taskId: string; text: string }>>([]);
  const listTasks = [{ id: 'task-archtech', text: 'Archtech', info: null, jobId: null, jobName: null }];
  const listOps: TaskListOps = {
    createListTask: async () => null,
    appendSubtasks: async (taskId, texts) => {
      setSubtasks((rows) => [...rows, ...texts.map((text) => ({ taskId, text }))]);
      return texts.length;
    },
    completeSubtasks: async () => 0,
    removeSubtasks: async () => 0,
    openTask: () => undefined,
    getSubtaskTexts: async () => [],
    listTasks: () => listTasks,
  };

  const jobs: Job[] = [
    {
      id: 'job-henderson',
      name: 'Henderson 2451',
      client: 'Morgan',
      location_text: 'Henderson',
      lat: null,
      lng: null,
      created_at: '',
    },
    {
      id: 'job-riverside',
      name: 'Riverside Apartments',
      client: 'Priya',
      location_text: 'Riverside',
      lat: null,
      lng: null,
      created_at: '',
    },
  ];

  return (
    <div>
      <CaptureSheet
        taskText={taskText}
        setTaskText={setTaskText}
        taskTime={taskTime}
        setTaskTime={setTaskTime}
        captureSuggestion={null}
        captureLocationSuggestion={null}
        captureLocationMemorySuggestion={null}
        captureJobSuggestion={null}
        captureContext={null}
        locationFieldVisible={false}
        captureLocation={captureLocation}
        setCaptureLocation={setCaptureLocation}
        captureLocationCoords={captureLocationCoords}
        setCaptureLocationCoords={setCaptureLocationCoords}
        manualLocationToggle={manualLocationToggle}
        setManualLocationToggle={setManualLocationToggle}
        showReminderField={showReminderField}
        setShowReminderField={setShowReminderField}
        captureSurfaceDate={captureSurfaceDate}
        setCaptureSurfaceDate={setCaptureSurfaceDate}
        jobs={jobs}
        captureJobId={captureJobId}
        setCaptureJobId={setCaptureJobId}
        thought={null}
        intendedTime=""
        locationResolution={null}
        declinedResolution={false}
        onConfirmResolution={() => undefined}
        onDeclineResolution={() => undefined}
        error=""
        onClose={() => undefined}
        userId={null}
        listTasks={listTasks}
        listOps={listOps}
        addTaskWithOverrides={async (overrides: CaptureCommitOverrides) => {
          const id = `task-${Math.random().toString(36).slice(2)}`;
          setWritten((rows) => [...rows, {
            text: overrides.text,
            surfaceDate: overrides.surfaceDate,
            dueDate: overrides.dueDate,
            intendedTime: overrides.intendedTime,
            jobId: overrides.jobId,
          }]);
          return id;
        }}
      />
      <pre data-testid="written-tasks" style={{ padding: 16, whiteSpace: 'pre-wrap' }}>
        {JSON.stringify({ written, subtasks }, null, 2)}
      </pre>
    </div>
  );
}
