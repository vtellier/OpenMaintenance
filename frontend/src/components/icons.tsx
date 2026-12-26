// The icons of the app (doc/gui/design.md, "Type, shape and pictures"):
// inline SVG lines in this one file, no icon library. The set and the
// drawings are the ones of the approved prototype. An icon sits next to its
// label and is decorative, so it is hidden from assistive technology; a
// control that is only an icon carries its name (aria-label) instead.

const PATHS = {
  home: 'M4 11l8-7 8 7v9H4z M10 20v-6h4v6',
  gear: 'M12 9a3 3 0 100 6 3 3 0 000-6z M12 3v3 M12 18v3 M3 12h3 M18 12h3 M5.6 5.6l2.2 2.2 M16.2 16.2l2.2 2.2 M18.4 5.6l-2.2 2.2 M7.8 16.2l-2.2 2.2',
  search: 'M11 4a7 7 0 100 14 7 7 0 000-14z M16 16l4 4',
  plus: 'M12 5v14 M5 12h14',
  clock: 'M12 4a8 8 0 100 16 8 8 0 000-16z M12 8v4l3 2',
  box: 'M4 8l8-4 8 4v8l-8 4-8-4z M4 8l8 4 8-4 M12 12v8',
  back: 'M15 5l-7 7 7 7',
  more: 'M5 12h.01 M12 12h.01 M19 12h.01',
  right: 'M9 5l7 7-7 7',
  file: 'M6 3h8l4 4v14H6z M14 3v4h4',
  image: 'M4 5h16v14H4z M4 16l5-5 4 4 3-3 4 4 M9 9h.01',
  pause: 'M9 6v12 M15 6v12',
  check: 'M5 12l5 5 9-10',
  edit: 'M4 20l4-1L19 8l-3-3L5 16z',
  down: 'M6 9l6 6 6-6',
  print: 'M7 9V4h10v5 M7 17H4V9h16v8h-3 M7 14h10v6H7z',
  warn: 'M12 4L2.5 20h19z M12 10v4.5 M12 17.4h.01',
  x: 'M6 6l12 12 M18 6L6 18',
  // Issue #361, answer 1: the tick of Home's green Do next message, and the
  // "i" of its info message, each in a circle.
  tick: 'M12 3a9 9 0 100 18 9 9 0 000-18z M8 12l2.5 2.5L16 9.5',
  info: 'M12 3a9 9 0 100 18 9 9 0 000-18z M12 11v5 M12 7.5h.01',
} as const

export type IconName = keyof typeof PATHS

export const iconNames = Object.keys(PATHS) as IconName[]

type IconProps = {
  name: IconName
  size?: number
  className?: string
}

export function Icon({ name, size = 22, className }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={name === 'more' ? 3 : 2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className ? 'icon ' + className : 'icon'}
    >
      <path d={PATHS[name]} />
    </svg>
  )
}
