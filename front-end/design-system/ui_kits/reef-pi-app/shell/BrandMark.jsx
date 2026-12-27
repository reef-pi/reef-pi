import React, { useId } from 'react'

/*
 * The reef-pi logomark: the "Tide Tile" (a paper tile with a green waterline and a
 * dot above it for the π). Same mark as the iOS app icon, the favicon and reef-pi.github.io.
 *
 * This is the two-tone small-size reduction (tile + waterline + dot) that the design
 * calls for at 48px and below; the full mark lives in design-system/assets/reef-pi-mark.svg.
 * Colours come from --reefpi-logo-*, which stay the same in every theme.
 */
export default function BrandMark ({ className = 'reefpi-brand-mark' }) {
  const clip = 'reefpi-tide-tile-' + useId().replace(/:/g, '')
  return (
    <svg className={className} viewBox='0 0 256 256' aria-hidden='true' focusable='false'>
      <defs>
        <clipPath id={clip}>
          <rect x='4' y='4' width='248' height='248' rx='60' />
        </clipPath>
      </defs>
      <rect x='4' y='4' width='248' height='248' rx='60' fill='var(--reefpi-logo-paper)' />
      <g clipPath={'url(#' + clip + ')'}>
        <path d='M4 136 q 31 -26 62 0 t 62 0 t 62 0 t 62 0 V 252 H 4 Z' fill='var(--reefpi-logo-ink)' />
      </g>
      <rect x='4' y='4' width='248' height='248' rx='60' fill='none' stroke='var(--reefpi-logo-ink)' strokeWidth='16' />
      <circle cx='128' cy='72' r='18' fill='var(--reefpi-logo-ink)' />
    </svg>
  )
}
