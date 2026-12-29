'use client';

import { useEffect, useState } from 'react';
import {
  readSpeedStore,
  screenLabel,
  SPEED_UPDATED_EVENT,
  type SpeedStore,
} from '@/lib/speed/screenTiming';

function msLabel(value: number | null): string {
  if (value === null) return 'Waiting…';
  return `${Math.round(value)} ms`;
}

/**
 * Read-only, owner-only timing panel. It renders the local timing record only:
 * no requests, no analytics upload, and no personal data.
 */
export default function SpeedPanel() {
  const [open, setOpen] = useState(false);
  const [store, setStore] = useState<SpeedStore>({ switches: [], coldStartMs: null, launchAt: null });

  useEffect(() => {
    const refresh = () => setStore(readSpeedStore());
    refresh();
    window.addEventListener(SPEED_UPDATED_EVENT, refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener(SPEED_UPDATED_EVENT, refresh);
      window.removeEventListener('storage', refresh);
    };
  }, []);

  const latestFirst = store.switches.slice().reverse();

  return (
    <div className="settings-panel speed-panel" data-speed-panel>
      <button
        type="button"
        className="speed-panel__toggle"
        aria-expanded={open}
        aria-controls="speed-panel-body"
        onClick={() => setOpen((value) => !value)}
        data-testid="speed-panel-toggle"
      >
        <span className="speed-panel__toggle-copy">
          <span className="settings-panel-title">Screen speed</span>
          <span className="settings-hint">
            Last 20 screen switches on this device. Read-only and stored locally.
          </span>
        </span>
        <span className="speed-panel__toggle-action">{open ? 'Hide' : 'Show'}</span>
      </button>

      {open ? (
        <div id="speed-panel-body" className="speed-panel__body">
          <p className="speed-panel__cold" data-testid="speed-cold-start">
            Cold start, last launch: <strong>{msLabel(store.coldStartMs)}</strong>
          </p>
          {latestFirst.length === 0 ? (
            <p className="settings-hint">
              No screen switches recorded yet. Switch between Today, Jobs, Meetings and Travel, then check here.
            </p>
          ) : (
            <div className="speed-panel__table-wrap">
              <table className="speed-panel__table">
                <thead>
                  <tr>
                    <th scope="col">Screen</th>
                    <th scope="col">Tap to first paint</th>
                    <th scope="col">Tap to fresh data</th>
                    <th scope="col">From cache</th>
                  </tr>
                </thead>
                <tbody>
                  {latestFirst.map((item) => (
                    <tr key={item.id} data-speed-screen={item.screen}>
                      <th scope="row">
                        {screenLabel(item.screen)}
                        {item.from ? <span className="speed-panel__from">from {screenLabel(item.from)}</span> : null}
                      </th>
                      <td>{msLabel(item.firstPaintMs)}</td>
                      <td>
                        {item.freshMs === null
                          ? 'Waiting…'
                          : item.freshFailed
                            ? `${Math.round(item.freshMs)} ms · refresh failed`
                            : msLabel(item.freshMs)}
                      </td>
                      <td>{item.firstPaintMs === null ? '—' : item.fromCache ? 'Yes' : 'No'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="settings-hint">
            Fresh data stays separate from the paint time. A failed refresh keeps the last good screen.
          </p>
        </div>
      ) : null}
    </div>
  );
}
