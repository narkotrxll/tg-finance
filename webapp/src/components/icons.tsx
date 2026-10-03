// Line icons for the tab bar and buttons (24×24, stroke = currentColor).
const base = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  "stroke-width": 1.8,
  "stroke-linecap": "round",
  "stroke-linejoin": "round",
} as const;

export const IconHome = () => (
  <svg {...base} aria-hidden="true">
    <path d="M3.5 10.5 12 4l8.5 6.5V19a1.5 1.5 0 0 1-1.5 1.5h-4.5v-6h-5v6H5A1.5 1.5 0 0 1 3.5 19z" />
  </svg>
);
export const IconList = () => (
  <svg {...base} aria-hidden="true">
    <path d="M8 6h12M8 12h12M8 18h12" />
    <circle cx="4" cy="6" r="1" />
    <circle cx="4" cy="12" r="1" />
    <circle cx="4" cy="18" r="1" />
  </svg>
);
export const IconChart = () => (
  <svg {...base} aria-hidden="true">
    <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
  </svg>
);
export const IconCalendar = () => (
  <svg {...base} aria-hidden="true">
    <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
    <path d="M3.5 10h17M8 3v4M16 3v4" />
  </svg>
);
export const IconMore = () => (
  <svg {...base} aria-hidden="true">
    <circle cx="12" cy="8" r="3.5" />
    <path d="M5 20c1.2-3.6 3.9-5.5 7-5.5s5.8 1.9 7 5.5" />
  </svg>
);
export const IconPlus = () => (
  <svg {...base} stroke-width={2.2} aria-hidden="true">
    <path d="M12 5v14M5 12h14" />
  </svg>
);
export const IconWarning = () => (
  <svg {...base} width="18" height="18" aria-hidden="true">
    <path d="M12 3 2.5 20h19z" />
    <path d="M12 10v4M12 17v.5" />
  </svg>
);
