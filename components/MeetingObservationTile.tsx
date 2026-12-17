'use client';

import { useState } from 'react';
import type {
  MeetingMedia,
  MeetingObservation,
} from '@/lib/meetingTypes';
import {
  evidenceSummary,
  fmtCapturedAt,
  observationEdit,
  type CapturedMedia,
} from '@/lib/meetingCapture';
import { useMeetingMediaCapture } from '@/hooks/useMeetingMediaCapture';
import MeetingPhotoCarousel from '@/components/MeetingPhotoCarousel';
import { AudioNote, PhotoImage } from '@/components/MediaRender';
import {
  deleteMediaBlob,
  isMediaRef,
} from '@/lib/mediaStore';
import { TrashIcon } from '@/components/icons';

export default function MeetingObservationTile(props: {
  observation: MeetingObservation;
  media: MeetingMedia[];
  saving: boolean;
  variant: 'detail' | 'grid';
  onDelete?: () => void;
  onAddMedia?: (
    observationId: string,
    captured: CapturedMedia
  ) => Promise<boolean>;
  onSaveEdit?: (
    observationId: string,
    text: string,
    removeMediaIds: string[],
    newMedia: CapturedMedia[]
  ) => Promise<boolean>;
  onOpen?: () => void;
  position?: number;
  total?: number;
}) {
  const {
    observation,
    media,
    saving,
    variant,
    onDelete,
    onAddMedia,
    onSaveEdit,
    onOpen,
    position,
    total,
  } = props;

  const cap = useMeetingMediaCapture();

  const [editing, setEditing] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [editText, setEditText] = useState('');
  const [removeIds, setRemoveIds] = useState<string[]>([]);
  const [newMedia, setNewMedia] = useState<CapturedMedia[]>([]);
  const [addingMedia, setAddingMedia] = useState(false);

  const ev = evidenceSummary(observation, media);
  const photos = media.filter(
    (m) => m.media_type === 'photo'
  );
  const audios = media.filter(
    (m) => m.media_type === 'audio'
  );

  const busy =
    saving ||
    addingMedia ||
    cap.recording;

  /*
   * Grid view is deliberately a real interactive control.
   *
   * Previously the whole card was a div with role="button".
   * That works in some pointer contexts but is less reliable on the
   * desktop surface and creates awkward nested-interaction semantics
   * once audio controls are present.
   *
   * The preview is now a native button, while audio remains outside it
   * so the audio player remains independently interactive.
   */
  if (variant === 'grid') {
    return (
      <div className="observation-tile observation-tile--grid">
        <button
          type="button"
          className="observation-grid-open"
          onClick={() => onOpen?.()}
          aria-label={
            total
              ? `Open observation ${position ?? 0} of ${total}`
              : 'Open observation'
          }
          style={{
            display: 'block',
            width: '100%',
            padding: 0,
            margin: 0,
            border: 0,
            background: 'transparent',
            color: 'inherit',
            font: 'inherit',
            textAlign: 'left',
            cursor: 'pointer',
          }}
        >
          {ev.photoCount > 0 && (
            <div className="observation-tile-photo">
              <PhotoImage
                uri={photos[0].local_uri}
                storagePath={photos[0].storage_path}
                alt=""
                className="observation-tile-photo-img"
              />

              {ev.photoCount > 1 && (
                <span className="observation-tile-photo-count">
                  1/{ev.photoCount}
                </span>
              )}
            </div>
          )}

          {ev.text.length > 0 && (
            <div className="observation-tile-text observation-tile-text--clamped">
              {observation.text}
            </div>
          )}

          {ev.photoCount === 0 &&
            ev.text.length === 0 &&
            audios.length === 0 && (
              <div
                className="observation-tile-text"
                style={{ color: 'var(--ink-faint)' }}
              >
                Observation
              </div>
            )}
        </button>

        {audios.map((m) => (
          <div
            key={m.id}
            className="observation-tile-grid-audio"
          >
            <AudioNote
              uri={m.local_uri}
              storagePath={m.storage_path}
              className="media-audio"
            />
          </div>
        ))}

        <div className="observation-tile-footer">
          <span className="observation-tile-captured">
            Captured {fmtCapturedAt(observation.captured_at)}
          </span>

          <button
            type="button"
            className="meeting-pill meeting-pill--quiet"
            onClick={() => onOpen?.()}
          >
            Open
          </button>
        </div>
      </div>
    );
  }

  const evidenceAfterEdit =
    media.filter(
      (m) => !removeIds.includes(m.id)
    ).length + newMedia.length;

  const canSaveEdit =
    observationEdit(
      editText,
      evidenceAfterEdit
    ) !== null;

  function startEdit() {
    setEditText(observation.text ?? '');
    setRemoveIds([]);
    setNewMedia([]);
    setEditing(true);
  }

  function cancelEdit() {
    for (const m of newMedia) {
      if (isMediaRef(m.uri)) {
        void deleteMediaBlob(m.uri);
      }
    }

    setEditing(false);
    setEditText('');
    setRemoveIds([]);
    setNewMedia([]);
  }

  function toggleRemove(id: string) {
    setRemoveIds((prev) =>
      prev.includes(id)
        ? prev.filter((x) => x !== id)
        : [...prev, id]
    );
  }

  function dropNewMedia(i: number) {
    const m = newMedia[i];

    if (m && isMediaRef(m.uri)) {
      void deleteMediaBlob(m.uri);
    }

    setNewMedia((prev) =>
      prev.filter((_, j) => j !== i)
    );
  }

  async function saveEdit() {
    const text = observationEdit(
      editText,
      evidenceAfterEdit
    );

    if (text === null) return;

    const ok = await onSaveEdit?.(
      observation.id,
      text,
      removeIds,
      newMedia
    );

    if (ok) {
      cancelEdit();
    }
  }

  function addPhoto() {
    cap.pickPhoto(async (m) => {
      await onAddMedia?.(
        observation.id,
        m
      );
    });
  }

  async function toggleVoice() {
    if (cap.recording) {
      cap.stopRecording();
      return;
    }

    setAddingMedia(true);

    const m = await cap.captureVoice();

    if (m) {
      await onAddMedia?.(
        observation.id,
        m
      );
    }

    setAddingMedia(false);
  }

  function editAddPhoto() {
    cap.pickPhoto((m) =>
      setNewMedia((prev) => [
        ...prev,
        m,
      ])
    );
  }

  async function editToggleVoice() {
    if (cap.recording) {
      cap.stopRecording();
      return;
    }

    setAddingMedia(true);

    const m = await cap.captureVoice();

    if (m) {
      setNewMedia((prev) => [
        ...prev,
        m,
      ]);
    }

    setAddingMedia(false);
  }

  return (
    <div className="observation-tile observation-tile--detail">
      {!editing &&
        photos.length > 0 && (
          <MeetingPhotoCarousel
            photos={photos}
          />
        )}

      {!editing &&
        ev.text.length > 0 && (
          <div className="observation-tile-text">
            {observation.text}
          </div>
        )}

      {!editing &&
        audios.map((m) => (
          <AudioNote
            key={m.id}
            uri={m.local_uri}
            storagePath={m.storage_path}
            className="media-audio observation-tile-audio"
          />
        ))}

      {editing && (
        <div className="observation-edit-lane">
          <textarea
            value={editText}
            onChange={(e) =>
              setEditText(e.target.value)
            }
            placeholder="What did you see, hear or notice?"
            rows={2}
            className="observation-capture-text"
          />

          {(media.length > 0 ||
            newMedia.length > 0) && (
            <div className="meeting-edit-media">
              {media.map((m) => {
                const removing =
                  removeIds.includes(m.id);

                return (
                  <div
                    key={m.id}
                    className={
                      removing
                        ? 'meeting-edit-media-item is-removing'
                        : 'meeting-edit-media-item'
                    }
                  >
                    {m.media_type === 'audio' ? (
                      <AudioNote
                        uri={m.local_uri}
                        storagePath={
                          m.storage_path
                        }
                        className="media-audio"
                      />
                    ) : (
                      <PhotoImage
                        uri={m.local_uri}
                        storagePath={
                          m.storage_path
                        }
                        alt=""
                        className="meeting-edit-media-thumb"
                      />
                    )}

                    <button
                      type="button"
                      className="meeting-pill meeting-pill--quiet"
                      onClick={() =>
                        toggleRemove(m.id)
                      }
                    >
                      {removing
                        ? 'Undo'
                        : 'Remove'}
                    </button>
                  </div>
                );
              })}

              {newMedia.map((m, i) => (
                <div
                  key={m.uri}
                  className="meeting-edit-media-item"
                >
                  {m.mediaType === 'audio' ? (
                    <AudioNote
                      uri={m.uri}
                      className="media-audio"
                    />
                  ) : (
                    <PhotoImage
                      uri={m.uri}
                      alt="Newly captured"
                      className="meeting-edit-media-thumb"
                    />
                  )}

                  <button
                    type="button"
                    className="meeting-pill meeting-pill--quiet"
                    onClick={() =>
                      dropNewMedia(i)
                    }
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="meeting-observation-actions">
            <button
              type="button"
              className="meeting-pill"
              onClick={editAddPhoto}
              disabled={busy}
            >
              + Photo
            </button>

            <button
              type="button"
              className={
                cap.recording
                  ? 'meeting-pill meeting-pill--primary'
                  : 'meeting-pill'
              }
              onClick={editToggleVoice}
              disabled={
                saving ||
                (addingMedia &&
                  !cap.recording)
              }
            >
              {cap.recording
                ? 'Recording…'
                : '+ Voice'}
            </button>
          </div>
        </div>
      )}

      {!editing && (
        <div className="observation-tile-footer">
          <span className="observation-tile-captured">
            Captured{' '}
            {fmtCapturedAt(
              observation.captured_at
            )}
          </span>

          {confirmingDelete ? (
            <div className="observation-delete-confirm" role="group" aria-label="Remove observation confirmation">
              <button
                type="button"
                className="meeting-pill meeting-pill--danger"
                onClick={() => {
                  setConfirmingDelete(false);
                  onDelete?.();
                }}
              >
                Confirm remove
              </button>
              <button
                type="button"
                className="meeting-pill"
                onClick={() => setConfirmingDelete(false)}
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="meeting-pill meeting-pill--icon meeting-pill--danger"
              onClick={() => setConfirmingDelete(true)}
              aria-label="Remove observation"
              disabled={busy}
            >
              <TrashIcon size={14} />
            </button>
          )}
        </div>
      )}

      <div className="meeting-observation-actions">
        {editing ? (
          <>
            <button
              type="button"
              className="meeting-pill meeting-pill--primary"
              onClick={saveEdit}
              disabled={
                busy || !canSaveEdit
              }
            >
              Save
            </button>

            <button
              type="button"
              className="meeting-pill"
              onClick={cancelEdit}
              disabled={
                saving || addingMedia
              }
            >
              Cancel
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="meeting-pill"
              onClick={startEdit}
              disabled={busy}
            >
              Edit
            </button>

            <button
              type="button"
              className="meeting-pill"
              onClick={addPhoto}
              disabled={busy}
            >
              + Photo
            </button>

            <button
              type="button"
              className={
                cap.recording
                  ? 'meeting-pill meeting-pill--primary'
                  : 'meeting-pill'
              }
              onClick={toggleVoice}
              disabled={
                busy && !cap.recording
              }
            >
              {cap.recording
                ? 'Recording…'
                : '+ Voice'}
            </button>
          </>
        )}
      </div>

      {cap.captureError && (
        <p className="meeting-capture-error">
          {cap.captureError}
        </p>
      )}

      <input
        ref={cap.photoRef}
        type="file"
        accept="image/*"
        capture="environment"
        style={{ display: 'none' }}
        onChange={
          cap.onPhotoInputChange
        }
      />
    </div>
  );
}
