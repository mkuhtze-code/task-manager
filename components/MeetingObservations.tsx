'use client';

import { useEffect, useMemo, useState } from 'react';
import type { ChangeEvent, RefObject } from 'react';
import type { MeetingMedia, MeetingObservation } from '@/lib/meetingTypes';
import { clampIndex, type CapturedMedia } from '@/lib/meetingCapture';
import { ObservationCapture } from '@/components/MeetingSheets';
import MeetingObservationCarousel from '@/components/MeetingObservationCarousel';
import MeetingObservationGrid from '@/components/MeetingObservationGrid';

// Notes section: carousel (default) with grid toggle, capture surface, and
// position. Draft state is owned by the meeting PAGE so picker lifecycles
// never cancel the draft. Capture sits ABOVE the carousel/grid.
export default function MeetingObservations(props: {
  id?: string;
  title?: string;
  observations: MeetingObservation[];
  mediaByObservation: Map<string, MeetingMedia[]>;
  saving: boolean;
  onSaveObservation: (draft: {
    text: string;
    media: CapturedMedia[];
    speaker?: 'customer' | 'us' | 'note';
  }) => Promise<boolean>;
  onDelete: (id: string) => void;
  onAddMedia: (observationId: string, captured: CapturedMedia) => Promise<boolean>;
  onSaveEdit: (
    observationId: string,
    text: string,
    removeMediaIds: string[],
    newMedia: CapturedMedia[]
  ) => Promise<boolean>;
  capturing: boolean;
  onStartObservation: () => void;
  draftText: string;
  draftMedia: CapturedMedia[];
  recording: boolean;
  captureError: string | null;
  onTextChange: (text: string) => void;
  onAddPhoto: () => void;
  onToggleVoice: () => void;
  voiceSourceLabel?: string;
  onChangeVoiceSource?: () => void;
  voiceSourceNotice?: string | null;
  onRemoveDraftMedia: (index: number) => void;
  onCancelObservation: () => void;
  photoInputRef: RefObject<HTMLInputElement | null>;
  onPhotoInputChange: (e: ChangeEvent<HTMLInputElement>) => void;
  /** The page can own one always-mounted picker so Log works before this panel mounts. */
  renderPhotoInput?: boolean;
}) {
  const {
    observations,
    mediaByObservation,
    saving,
    onSaveObservation,
    onDelete,
    onAddMedia,
    onSaveEdit,
    capturing,
    onStartObservation,
    draftText,
    draftMedia,
    recording,
    captureError,
    onTextChange,
    onAddPhoto,
    onToggleVoice,
    voiceSourceLabel,
    onChangeVoiceSource,
    voiceSourceNotice,
    onRemoveDraftMedia,
    onCancelObservation,
    photoInputRef,
    onPhotoInputChange,
    renderPhotoInput = true,
  } = props;

  const sortedObservations = useMemo(() => {
    return [...observations].sort((a, b) => {
      const timeA = a.created_at || a.captured_at || '';
      const timeB = b.created_at || b.captured_at || '';
      if (timeA !== timeB) {
        return timeB.localeCompare(timeA);
      }
      return b.id.localeCompare(a.id);
    });
  }, [observations]);

  const [view, setView] = useState<'carousel' | 'grid'>('carousel');
  const [index, setIndex] = useState(0);
  const count = sortedObservations.length;

  const setSafeIndex = (i: number) => setIndex(clampIndex(i, count));

  useEffect(() => {
    setIndex((cur) => clampIndex(cur, count));
  }, [count]);

  async function handleSaveObservation(draft: {
    text: string;
    media: CapturedMedia[];
    speaker?: 'customer' | 'us' | 'note';
  }) {
    const ok = await onSaveObservation(draft);
    if (ok) setIndex(0);
    return ok;
  }

  return (
    <section id={props.id} className="detail-section ins-detail-section commitment-observations">
      <div className="detail-section-title-row ins-detail-section__header">
        <div className="detail-section-title ins-detail-section__title">{props.title ?? 'Notes'}</div>
        <div className="observation-header-actions">
          {count > 0 && (
            <button
              type="button"
              className="meeting-pill"
              onClick={() => setView(view === 'carousel' ? 'grid' : 'carousel')}
              disabled={capturing}
            >
              {view === 'carousel' ? 'Grid' : 'Carousel'}
            </button>
          )}
          <button
            type="button"
            className="meeting-pill"
            data-walkthrough="meeting-log-open"
            onClick={onStartObservation}
            disabled={capturing || saving}
          >
            + Note
          </button>
        </div>
      </div>

      {capturing && (
        <ObservationCapture
          saving={saving}
          text={draftText}
          media={draftMedia}
          recording={recording}
          captureError={captureError}
          onTextChange={onTextChange}
          onAddPhoto={onAddPhoto}
          onToggleVoice={onToggleVoice}
          voiceSourceLabel={voiceSourceLabel}
          onChangeVoiceSource={onChangeVoiceSource}
          voiceSourceNotice={voiceSourceNotice}
          onRemoveMedia={onRemoveDraftMedia}
          onSave={handleSaveObservation}
          onCancel={onCancelObservation}
        />
      )}

      {count === 0 && !capturing && (
        <p className="meeting-empty ins-detail-empty">
          No notes, photos or voice notes saved yet. Use Log, or + Note here, to add one.
        </p>
      )}

      {count > 0 && view === 'carousel' && (
        <MeetingObservationCarousel
          observations={sortedObservations}
          mediaByObservation={mediaByObservation}
          saving={saving}
          index={index}
          onIndexChange={setSafeIndex}
          onDelete={onDelete}
          onAddMedia={onAddMedia}
          onSaveEdit={onSaveEdit}
        />
      )}

      {count > 0 && view === 'grid' && (
        <MeetingObservationGrid
          observations={sortedObservations}
          mediaByObservation={mediaByObservation}
          onOpen={(i) => {
            setIndex(i);
            setView('carousel');
          }}
        />
      )}

      {renderPhotoInput ? (
        <input
          ref={photoInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          style={{ display: 'none' }}
          onChange={onPhotoInputChange}
        />
      ) : null}
    </section>
  );
}
