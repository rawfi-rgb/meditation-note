// 가는 선 아이콘 — 이모지 대신 쓴다. 24px 격자, 1.5px 선.
const PATHS = {
  menu: 'M4 7h16M4 12h16M4 17h16',
  search: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13ZM20 20l-4.8-4.8',
  plus: 'M12 5v14M5 12h14',
  mic: 'M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3ZM6 11.5a6 6 0 0 0 12 0M12 17.5V20',
  book: 'M4 5.5C6.5 4.5 9.5 4.5 12 6c2.5-1.5 5.5-1.5 8-.5V19c-2.5-1-5.5-1-8 .5-2.5-1.5-5.5-1.5-8-.5V5.5ZM12 6v13.5',
  chat: 'M5 5h14v10H10l-4 4v-4H5V5Z',
  trash: 'M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12',
  back: 'M15 5l-7 7 7 7',
  close: 'M6 6l12 12M18 6 6 18',
  chevron: 'M9 6l6 6-6 6',
  cloud: 'M7 18h10a4 4 0 0 0 .6-7.96A5.5 5.5 0 0 0 7 9.5 4.25 4.25 0 0 0 7 18Z',
  import: 'M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19h14',
  settings: 'M4 7h10M18 7h2M4 17h4M12 17h8M16 5v4M10 15v4',
  edit: 'M5 19h3.5L18 9.5 14.5 6 5 15.5V19Z',
  external: 'M14 5h5v5M19 5l-8 8M17 14v5H5V7h5',
  copy: 'M8 8h11v11H8zM5 16V5h11',
  undo: 'M9 7 5 11l4 4M5 11h9a5 5 0 0 1 0 10h-2',
  pause: 'M9 6v12M15 6v12',
  stop: 'M7 7h10v10H7z',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  share: 'M12 15V4M8 8l4-4 4 4M6 12v7h12v-7',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 18, className = '' }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg
      className={`icon ${className}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
