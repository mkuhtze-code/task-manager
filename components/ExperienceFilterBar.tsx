'use client';

import { useEffect, useRef, useState } from 'react';

type ExperienceFilterOption<Key extends string> = {
  key: Key;
  label: string;
  count?: number;
};

type ExperienceFilterBarProps<Key extends string> = {
  ariaLabel: string;
  value: Key;
  onChange: (value: Key) => void;
  options: readonly ExperienceFilterOption<Key>[];
  className?: string;
};

/** One mobile filter control for every workspace; only its options differ. */
export function ExperienceFilterBar<Key extends string>({
  ariaLabel,
  value,
  onChange,
  options,
  className,
}: ExperienceFilterBarProps<Key>) {
  const classes = ['experience-filter-bar', className].filter(Boolean).join(' ');
  const [morphing, setMorphing] = useState(false);
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    setMorphing(true);
    const timer = window.setTimeout(() => setMorphing(false), 240);
    return () => window.clearTimeout(timer);
  }, [value]);

  return (
    <div className={classes} role="tablist" aria-label={ariaLabel}>
      {options.map((option) => (
        <button
          key={option.key}
          type="button"
          role="tab"
          aria-selected={value === option.key}
          className={value === option.key ? 'segmented-btn active' : 'segmented-btn'}
          data-morphing={value === option.key && morphing ? 'true' : undefined}
          onClick={() => onChange(option.key)}
        >
          {option.label}{option.count !== undefined ? ` · ${option.count}` : ''}
        </button>
      ))}
    </div>
  );
}
