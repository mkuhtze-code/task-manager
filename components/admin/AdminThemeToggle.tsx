'use client';

import { useEffect, useState } from 'react';

/** Light / dark toggle for the admin shell. Saved under the app's theme key. */
export default function AdminThemeToggle() {
  const [theme, setTheme] = useState<'light' | 'dark'>('light');

  useEffect(() => {
    const current = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    setTheme(current);
  }, []);

  function toggle() {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    document.documentElement.setAttribute('data-theme', next === 'dark' ? 'dark' : 'light');
    if (next === 'light') document.documentElement.removeAttribute('data-theme');
    try {
      window.localStorage.setItem('dokkit-theme', next);
    } catch {
      /* storage may be unavailable */
    }
  }

  return (
    <button
      type="button"
      className="adm-theme-toggle"
      onClick={toggle}
      aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
      title={theme === 'dark' ? 'Light theme' : 'Dark theme'}
    >
      {theme === 'dark' ? 'Light' : 'Dark'}
    </button>
  );
}
