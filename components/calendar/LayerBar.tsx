'use client';

/**
 * The layer bar.
 *
 * One switch per layer, with the period count kept visible when the layer is
 * off. That count is the reminder: the drawing changed, the fit read did not.
 * A layer that did not load shows a dash, because a zero would say "empty".
 */

import InfoTip from '@/components/InfoTip';
import {
  CALENDAR_LAYERS,
  LAYER_META,
  layerLabels,
  type CalendarLayer,
} from '@/lib/calendar/layers';

function LockGlyph() {
  return (
    <svg viewBox="0 0 12 12" focusable="false">
      <rect x="2.4" y="5.1" width="7.2" height="5.2" rx="1" />
      <path d="M4.1 5.1V3.9a1.9 1.9 0 0 1 3.8 0v1.2" fill="none" />
    </svg>
  );
}

function Glyph({ layer }: { layer: CalendarLayer }) {
  if (layer === 'external') {
    return (
      <span
        className="calendar-layer__glyph calendar-layer__glyph--lock"
        data-layer={layer}
        aria-hidden="true"
      >
        <LockGlyph />
      </span>
    );
  }
  return <span className="calendar-layer__glyph" data-layer={layer} aria-hidden="true" />;
}

export default function LayerBar({
  counts,
  unavailable,
  hidden,
  soloLayer,
  onToggle,
  onAll,
  onSolo,
}: {
  counts: Record<CalendarLayer, number>;
  unavailable: CalendarLayer[];
  hidden: Set<CalendarLayer>;
  soloLayer: CalendarLayer | null;
  onToggle: (layer: CalendarLayer) => void;
  onAll: () => void;
  onSolo: () => void;
}) {
  const drawn = (layer: CalendarLayer) => (soloLayer ? soloLayer === layer : !hidden.has(layer));
  const allOn = !soloLayer && hidden.size === 0;

  const note = unavailable.length
    ? `${layerLabels(unavailable)} did not load. The fit read cannot count ${
        unavailable.length === 1 ? 'that layer' : 'those layers'
      }.`
    : soloLayer
      ? `Solo on: only ${LAYER_META[soloLayer].label} is drawn. Every layer still counts.`
      : hidden.size > 0
        ? 'Hidden layers still count. A layer you switch off leaves the drawing, not the fit read.'
        : 'Every layer is drawn. The fit read always counts all four.';

  return (
    <section
      className="calendar-layers"
      aria-label="Calendar layers"
      data-solo={soloLayer ? 'true' : undefined}
    >
      <div className="calendar-layers__row">
        <span className="calendar-layers__title">
          Layers
          <InfoTip label="About calendar layers">{note}</InfoTip>
        </span>
        <div className="calendar-layers__pills">
          {CALENDAR_LAYERS.map((layer) => {
            const isDrawn = drawn(layer);
            const missing = unavailable.includes(layer);
            const count = counts[layer];
            return (
              <button
                key={layer}
                type="button"
                className="calendar-layer"
                data-layer={layer}
                data-on={isDrawn ? 'true' : 'false'}
                data-soloed={soloLayer === layer ? 'true' : undefined}
                data-unavailable={missing ? 'true' : undefined}
                aria-pressed={isDrawn}
                aria-label={
                  missing
                    ? `${LAYER_META[layer].label}, ${LAYER_META[layer].form}, count unknown, the read did not load.`
                    : `${LAYER_META[layer].label}, ${LAYER_META[layer].form}, ${count} ${
                        count === 1 ? 'commitment' : 'commitments'
                      } in this period. ${
                        isDrawn ? 'Drawn' : 'Hidden from the drawing, still counted'
                      }.`
                }
                onClick={() => onToggle(layer)}
              >
                <Glyph layer={layer} />
                <span className="calendar-layer__label">{LAYER_META[layer].label}</span>
                <span className="calendar-layer__form">
                  {missing ? 'Not loaded' : isDrawn ? 'Shown' : 'Hidden'}
                  {layer === 'external' ? ' · read-only' : ''}
                </span>
                <span className="calendar-layer__count">{missing ? '—' : count}</span>
              </button>
            );
          })}
        </div>
        <div className="calendar-layers__actions">
          <button
            type="button"
            className="calendar-layers__action"
            onClick={onAll}
            disabled={allOn}
          >
            Show all layers
          </button>
          <button
            type="button"
            className="calendar-layers__action"
            aria-pressed={soloLayer !== null}
            onClick={onSolo}
          >
            Solo one layer
          </button>
        </div>
      </div>
    </section>
  );
}
