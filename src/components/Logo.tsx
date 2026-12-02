import { useId } from 'react'

/** The Stocked mark: a jar, half full, on the violet → pink tile. Same drawing as public/favicon.svg. */
export function Logo({ size = 40, className }: { size?: number; className?: string }) {
  const g = useId()
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <linearGradient id={g} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#7c3aed" />
          <stop offset=".55" stopColor="#c026d3" />
          <stop offset="1" stopColor="#db2777" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="15" fill={`url(#${g})`} />
      <rect x="23" y="12" width="18" height="5.5" rx="2.75" fill="#fff" />
      <rect x="17" y="21" width="30" height="31" rx="8.5" fill="none" stroke="#fff" strokeWidth="4" />
      <path d="M19 36H45V44.5A6.5 6.5 0 0 1 38.5 51H25.5A6.5 6.5 0 0 1 19 44.5Z" fill="#fff" />
    </svg>
  )
}
