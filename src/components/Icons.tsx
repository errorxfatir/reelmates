import type { ReactNode, SVGProps } from 'react'

const PATHS: Record<string, ReactNode> = {
  home: (
    <>
      <path d="M3 10.6 12 3l9 7.6V20a1.4 1.4 0 0 1-1.4 1.4H15v-6.8H9v6.8H4.4A1.4 1.4 0 0 1 3 20Z" />
    </>
  ),
  calendar: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="3" />
      <path d="M8 3v4M16 3v4M3 10h18" />
    </>
  ),
  book: (
    <>
      <path d="M4 5.2c0-1.2 1-1.7 2-1.7h13v16.9H6c-1 0-2 .5-2 1.6Z" />
      <path d="M4 20.4c0 1.1 1 1.6 2 1.6h13" />
      <path d="M8.4 7.8h5.2M8.4 11.2h3.4" />
    </>
  ),
  quote: (
    <>
      <path d="M9.5 6C6.5 7.4 4.8 9.8 4.8 13v5h5.6v-5.6H7.6c.2-1.8 1.1-3 2.9-3.9Z" />
      <path d="M19.2 6c-3 1.4-4.7 3.8-4.7 7v5h5.6v-5.6h-2.8c.2-1.8 1.1-3 2.9-3.9Z" />
    </>
  ),
  camera: (
    <>
      <rect x="3" y="6" width="12.5" height="12" rx="2.5" />
      <path d="m15.5 10.5 5-3v9l-5-3Z" />
      <circle cx="7" cy="4.2" r="1.6" />
      <circle cx="11.4" cy="4.2" r="1.6" />
    </>
  ),
  bookmark: (
    <>
      <path d="M6.5 3h11A1.5 1.5 0 0 1 19 4.5V21l-7-4.4L5 21V4.5A1.5 1.5 0 0 1 6.5 3Z" />
    </>
  ),
  compass: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m16.2 7.8-2.1 6.3-6.3 2.1 2.1-6.3Z" />
    </>
  ),
  eye: (
    <>
      <path d="M2.5 12S6 5.8 12 5.8 21.5 12 21.5 12 18 18.2 12 18.2 2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  users: (
    <>
      <circle cx="9" cy="8" r="3.4" />
      <path d="M2.8 20.4c0-3.4 2.8-5.6 6.2-5.6s6.2 2.2 6.2 5.6" />
      <path d="M16.4 5.2a3.2 3.2 0 0 1 0 6.2M17.6 14.6c2.2.5 3.8 2.3 3.8 4.6" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c0-4.2 3.6-6.4 8-6.4s8 2.2 8 6.4" />
    </>
  ),
  lock: (
    <>
      <rect x="4" y="10" width="16" height="11" rx="2.5" />
      <path d="M8 10V7a4 4 0 0 1 8 0v3" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  left: <path d="m14.5 5-7 7 7 7" />,
  right: <path d="m9.5 5 7 7-7 7" />,
  down: <path d="m5 9 7 7 7-7" />,
  up: <path d="m5 15 7-7 7 7" />,
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.6-3.6" />
    </>
  ),
  x: <path d="M6 6l12 12M18 6 6 18" />,
  star: <path d="m12 3.5 2.6 5.4 5.9.8-4.3 4.2 1 5.9-5.2-2.8-5.2 2.8 1-5.9L3.5 9.7l5.9-.8Z" />,
  sparkles: (
    <>
      <path d="M12 3.5 13.7 8l4.5 1.7-4.5 1.6L12 16l-1.7-4.7L5.8 9.7 10.3 8Z" />
      <path d="M18.5 14.5l.9 2.2 2.1.8-2.1.8-.9 2.2-.8-2.2-2.2-.8 2.2-.8Z" />
    </>
  ),
  shuffle: (
    <>
      <path d="M3 6h3.2c4.4 0 5.2 12 9.6 12H21" />
      <path d="M3 18h3.2c1.6 0 2.7-1.6 3.7-3.5M14 9.5C14.9 7.4 15.8 6 17 6h4" />
      <path d="m18 3 3 3-3 3M18 15l3 3-3 3" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="8.6" />
      <path d="M12 7.4V12l3.2 1.9" />
    </>
  ),
  trash: (
    <>
      <path d="M4 7h16M9.5 7V4.8h5V7M6.5 7l.9 13.2h9.2L17.5 7" />
      <path d="M10.4 11v5.4M13.6 11v5.4" />
    </>
  ),
  pencil: (
    <>
      <path d="M4 20h4.2L20 8.2 15.8 4 4 15.8Z" />
      <path d="m14 5.8 4.2 4.2" />
    </>
  ),
  link: (
    <>
      <path d="M10 13.6a4 4 0 0 0 5.7 0l2.6-2.6a4 4 0 1 0-5.7-5.7L11.4 6.5" />
      <path d="M14 10.4a4 4 0 0 0-5.7 0l-2.6 2.6a4 4 0 1 0 5.7 5.7l1.2-1.2" />
    </>
  ),
  crown: <path d="M3 7.5 7.5 11 12 5l4.5 6L21 7.5 19.5 18h-15Z" />,
  copy: (
    <>
      <rect x="9" y="9" width="11" height="11" rx="2.4" />
      <path d="M15 5.5A1.5 1.5 0 0 0 13.5 4h-8A1.5 1.5 0 0 0 4 5.5v8A1.5 1.5 0 0 0 5.5 15" />
    </>
  ),
  check: <path d="m5 12.8 4.3 4.2L19 6" />,
  logout: (
    <>
      <path d="M14 4h4.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H14" />
      <path d="M10 8 6 12l4 4M6 12h9" />
    </>
  ),
  film: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4" />
    </>
  ),
  sliders: (
    <>
      <path d="M4 8h9M17 8h3M4 16h3M11 16h9" />
      <circle cx="15" cy="8" r="2" />
      <circle cx="9" cy="16" r="2" />
    </>
  ),
  play: <path d="M8 5.5v13l11-6.5Z" />,
  message: <path d="M20 12a7.6 7.6 0 0 1-7.8 7.4 8.6 8.6 0 0 1-3.4-.7L4 20l1.3-4.2A7.3 7.3 0 0 1 4.4 12 7.6 7.6 0 0 1 12.2 4.6 7.6 7.6 0 0 1 20 12Z" />,
  more: (
    <>
      <circle cx="6" cy="12" r="1.2" />
      <circle cx="12" cy="12" r="1.2" />
      <circle cx="18" cy="12" r="1.2" />
    </>
  ),
  grid: (
    <>
      <rect x="3.5" y="3.5" width="7" height="7" rx="2" />
      <rect x="13.5" y="3.5" width="7" height="7" rx="2" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="2" />
      <rect x="13.5" y="13.5" width="7" height="7" rx="2" />
    </>
  ),
  pin: (
    <>
      <path d="M12 21s7-6.1 7-11a7 7 0 1 0-14 0c0 4.9 7 11 7 11Z" />
      <circle cx="12" cy="10" r="2.6" />
    </>
  ),
  arrow: <path d="M4 12h15m-6-6 6 6-6 6" />,
  google: <path d="M21 12.2c0-.7-.1-1.3-.2-1.9H12v3.6h5c-.2 1.2-.9 2.2-1.9 2.9v2.4h3c1.8-1.7 2.9-4.1 2.9-7Z" />,
  bolt: <path d="M13 2 4.5 13.2h6L11 22l8.5-11.2h-6Z" />,
  bell: (
    <>
      <path d="M18 9a6 6 0 1 0-12 0c0 6-2.4 7.2-2.4 7.2h16.8S18 15 18 9Z" />
      <path d="M10 20a2.2 2.2 0 0 0 4 0" />
    </>
  ),
}

export type IconName = keyof typeof PATHS

export function Icon({ name, size = 18, filled = false, ...rest }: { name: IconName; size?: number; filled?: boolean } & SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={filled ? 0 : 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      {PATHS[name]}
    </svg>
  )
}

export function BrandMark({ size = 30 }: { size?: number }) {
  return (
    <svg viewBox="0 0 40 40" width={size} height={size} aria-hidden="true">
      <rect x="1" y="1" width="38" height="38" rx="11" fill="#e50914" />
      <path d="M11 29V11h8.2c4 0 6.4 2.2 6.4 5.6 0 2.6-1.4 4.4-3.7 5.2L26 29h-4.4l-3.5-6.4h-3V29Zm4.1-9.5h3.7c1.9 0 3-.9 3-2.4s-1.1-2.4-3-2.4h-3.7Z" fill="#fff" />
    </svg>
  )
}
