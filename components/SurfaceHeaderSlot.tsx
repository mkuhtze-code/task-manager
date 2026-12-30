'use client';

import { createContext, useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/**
 * One header slot for the four main surfaces.
 *
 * AppChrome renders the slot at the same place on every main page (top of the
 * content area, above the status banners). Today renders its header directly
 * in the slot; Jobs, Meetings and Travel portal their header into it. That
 * keeps the card in exactly the same place when a tab changes, so the page
 * transition can morph the header in place instead of jumping.
 */
export const SurfaceHeaderSlotContext = createContext<HTMLElement | null>(null);

export function SurfaceHeaderPortal({ children }: { children: ReactNode }) {
  const slot = useContext(SurfaceHeaderSlotContext);
  if (!slot) return null;
  return createPortal(children, slot);
}
