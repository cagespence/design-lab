// Icons carry the board's controls; their words live in the tooltip and the accessible name (D23).
const PATHS = {
  back: 'M10 3 5 8l5 5',
  left: 'M10 3 5 8l5 5',
  right: 'm6 3 5 5-5 5',
  close: 'M4 4l8 8M12 4l-8 8',
  info: 'M8 7v4.5M8 4.6v.1M14 8A6 6 0 1 1 2 8a6 6 0 0 1 12 0Z',
  play: 'M5 3.5v9l7-4.5-7-4.5Z',
  frames: 'M2 3.5h5v4H2zM9 3.5h5v4H9zM2 9.5h5v4H2zM9 9.5h5v4H9z',
  across: 'M2 4h12M2 8h12M2 12h12M5 2.5v3M10 6.5v3M7 10.5v3',
  restart: 'M3 8a5 5 0 1 0 1.5-3.6M3 2.5v2.5h2.5',
  zoomin: 'M7 4.5v5M4.5 7h5M11 11l3 3M12 7A5 5 0 1 1 2 7a5 5 0 0 1 10 0Z',
  zoomout: 'M4.5 7h5M11 11l3 3M12 7A5 5 0 1 1 2 7a5 5 0 0 1 10 0Z',
  filter: 'M2 3.5h12L9.5 9v4l-3 1.5V9L2 3.5Z',
  notes: 'M3 2.5h10v9H7l-3 2.5v-2.5H3z',
  comment: 'M3 2.5h10v9H7l-3 2.5v-2.5H3zM6 6h4M6 8.5h2.5',
  star: 'm8 2 1.8 3.8 4.2.5-3.1 2.9.8 4.1L8 11.3l-3.7 2 .8-4.1L2 6.3l4.2-.5L8 2Z',
  check: 'm3 8.5 3 3 7-7',
  eye: 'M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8ZM8 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z',
  trash: 'M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5',
  'k-remove': 'M5 8h6M14 8A6 6 0 1 1 2 8a6 6 0 0 1 12 0Z',
  'k-rework': 'M10.5 2.5l3 3L6 13H3v-3l7.5-7.5Z',
  'k-variations': 'M5.5 2.5h8v8h-8zM2.5 5.5v8h8',
  'k-note': 'M3 2.5h10v9H7l-3 2.5v-2.5H3z',
  addcomment: 'M3 2.5h10v9H7l-3 2.5v-2.5H3zM8 4.5v4.5M5.75 6.75h4.5',
  send: 'M8 13V3.5M4 7.5l4-4 4 4',
  external: 'M9 2.5h4.5V7M13.5 2.5 7.5 8.5M11.5 9.5v4h-9v-9h4',
  grid: 'M2.5 2.5h4v4h-4zM9.5 2.5h4v4h-4zM2.5 9.5h4v4h-4zM9.5 9.5h4v4h-4z',
  gates: 'M2.5 5 8 2l5.500 3L8 8 2.500 5ZM2.500 8 8 11l5.500-3M2.500 11 8 14l5.500-3',
  mic: 'M8 2a2.25 2.25 0 0 1 2.25 2.25v3.5a2.25 2.25 0 0 1-4.5 0v-3.5A2.25 2.25 0 0 1 8 2ZM4 7.75a4 4 0 0 0 8 0M8 11.75V14M6 14h4',
  pin: 'M8 14s4.5-4.2 4.5-7.5a4.5 4.5 0 1 0-9 0C3.5 9.800 8 14 8 14ZM8 8a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z',
  agent: 'M4 5.500h8a1.500 1.500 0 0 1 1.500 1.500v4.500a1.500 1.500 0 0 1-1.500 1.500H4a1.500 1.500 0 0 1-1.500-1.500V7A1.500 1.500 0 0 1 4 5.500ZM8 5.500V3M6 8.500v1.500M10 8.500v1.500',
  wider: 'M6 2.500H2.500V6M10 2.500h3.500V6M6 13.500H2.500V10M10 13.500h3.500V10',
  up: 'm3.500 10 4.500-4.500 4.500 4.500',
  down: 'm3.500 6 4.500 4.500L12.500 6',
  agree: 'm3 8.500 3 3 7-7',
  reply: 'M6.500 3.500 2.500 7.500l4 4M2.500 7.500h7a4 4 0 0 1 4 4v1',
  sparkle: 'M8 2l1.2 3.8L13 7l-3.8 1.2L8 12l-1.2-3.8L3 7l3.8-1.2L8 2Z',
};

export function Icon({ name, className = '' }) {
  return (
    <svg className={`ic ${className}`} viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"
      fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d={PATHS[name]} />
    </svg>
  );
}
