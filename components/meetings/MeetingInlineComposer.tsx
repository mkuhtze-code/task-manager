'use client';

/**
 * One inline composer used by People, Decisions and Actions.
 * The page owns state and persistence; this component owns the layout so the
 * three sections read as the same control, not three forms.
 */
export default function MeetingInlineComposer({
  id,
  label,
  placeholder,
  value,
  submitLabel,
  disabled = false,
  onChange,
  onSubmit,
}: {
  id: string;
  label: string;
  placeholder: string;
  value: string;
  submitLabel: string;
  disabled?: boolean;
  onChange: (value: string) => void;
  onSubmit: () => void;
}) {
  const empty = value.trim().length === 0;
  return (
    <form
      className="meeting-inline-composer"
      onSubmit={(event) => {
        event.preventDefault();
        if (!empty && !disabled) onSubmit();
      }}
    >
      <label className="meeting-inline-composer__label" htmlFor={id}>
        {label}
      </label>
      <div className="meeting-inline-composer__row">
        <input
          id={id}
          type="text"
          value={value}
          placeholder={placeholder}
          autoFocus
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
        />
        <button
          type="submit"
          className="meeting-record-action meeting-record-action--solid"
          disabled={disabled || empty}
        >
          {submitLabel}
        </button>
      </div>
    </form>
  );
}
