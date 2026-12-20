/** Line icons, 24-grid, drawn for this app. stroke = currentColor. */
type P = { size?: number; className?: string };
const base = (size = 22) => ({
  width: size,
  height: size,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
});

export const IconFuel = ({ size, className }: P) => (
  <svg {...base(size)} className={className}>
    <path d="M12 3c3 3.5 6 6.6 6 10.2A6 6 0 0 1 6 13.2C6 9.6 9 6.5 12 3Z" />
    <path d="M12 17.5a2.6 2.6 0 0 1-2.6-2.6c0-1.6 1.3-2.9 2.6-4.4 1.3 1.5 2.6 2.8 2.6 4.4a2.6 2.6 0 0 1-2.6 2.6Z" />
  </svg>
);
export const IconSwim = ({ size, className }: P) => (
  <svg {...base(size)} className={className}>
    <path d="M2 17c1.7 0 1.7-1.4 3.3-1.4S7 17 8.7 17s1.7-1.4 3.3-1.4 1.6 1.4 3.3 1.4 1.7-1.4 3.4-1.4S20.3 17 22 17" />
    <path d="M2 21c1.7 0 1.7-1.4 3.3-1.4S7 21 8.7 21s1.7-1.4 3.3-1.4 1.6 1.4 3.3 1.4 1.7-1.4 3.4-1.4S20.3 21 22 21" />
    <circle cx="16.5" cy="6.5" r="2" />
    <path d="m4.5 12.5 4.2-4.4 3 2.4 2.8-2" />
  </svg>
);
export const IconGym = ({ size, className }: P) => (
  <svg {...base(size)} className={className}>
    <path d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11" />
  </svg>
);
export const IconCalendar = ({ size, className }: P) => (
  <svg {...base(size)} className={className}>
    <rect x="3.5" y="5" width="17" height="15.5" rx="3" />
    <path d="M3.5 10h17M8 3v4M16 3v4" />
    <path d="m9.5 15 1.8 1.8 3.4-3.6" />
  </svg>
);
export const IconUser = ({ size, className }: P) => (
  <svg {...base(size)} className={className}>
    <circle cx="12" cy="8" r="3.6" />
    <path d="M4.5 20.5c1.2-3.8 4.2-5.6 7.5-5.6s6.3 1.8 7.5 5.6" />
  </svg>
);
export const IconEye = ({ size, className, off }: P & { off?: boolean }) => (
  <svg {...base(size)} className={className}>
    <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
    <circle cx="12" cy="12" r="2.8" />
    {off && <path d="M4 4l16 16" />}
  </svg>
);
export const IconPlus = ({ size, className }: P) => (
  <svg {...base(size)} className={className}>
    <path d="M12 5v14M5 12h14" />
  </svg>
);
export const IconCamera = ({ size, className }: P) => (
  <svg {...base(size)} className={className}>
    <path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.6l1.4-2h5l1.4 2h1.6A2.5 2.5 0 0 1 20 8.5v8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5v-8Z" />
    <circle cx="12" cy="12.5" r="3.4" />
  </svg>
);
export const IconCopy = ({ size, className }: P) => (
  <svg {...base(size)} className={className}>
    <rect x="8" y="8" width="12" height="12" rx="2.5" />
    <path d="M16 8V6.5A2.5 2.5 0 0 0 13.5 4h-7A2.5 2.5 0 0 0 4 6.5v7A2.5 2.5 0 0 0 6.5 16H8" />
  </svg>
);
export const IconCheck = ({ size, className }: P) => (
  <svg {...base(size)} className={className}>
    <path d="m5 12.5 4.5 4.5L19 7.5" />
  </svg>
);
export const IconClose = ({ size, className }: P) => (
  <svg {...base(size)} className={className}>
    <path d="M6 6l12 12M18 6 6 18" />
  </svg>
);
export const IconChevron = ({ size, className, dir = "right" }: P & { dir?: "right" | "left" | "down" | "up" }) => (
  <svg {...base(size)} className={className} style={{ transform: { right: "", left: "rotate(180deg)", down: "rotate(90deg)", up: "rotate(-90deg)" }[dir] }}>
    <path d="m9 5 7 7-7 7" />
  </svg>
);
export const IconScale = ({ size, className }: P) => (
  <svg {...base(size)} className={className}>
    <rect x="3.5" y="3.5" width="17" height="17" rx="4" />
    <path d="M8 9.5a5.5 5.5 0 0 1 8 0" />
    <path d="m12 9.8 1.4-2" />
  </svg>
);
export const IconTreat = ({ size, className }: P) => (
  <svg {...base(size)} className={className}>
    <path d="M4 11h16l-1.6 8.2a2 2 0 0 1-2 1.8H7.6a2 2 0 0 1-2-1.8L4 11Z" />
    <path d="M7.5 11 9 4.5M16.5 11 15 4.5M3 11h18" />
  </svg>
);
export const IconTimer = ({ size, className }: P) => (
  <svg {...base(size)} className={className}>
    <circle cx="12" cy="13.5" r="7.5" />
    <path d="M12 9.5v4l2.5 2M9.5 2.5h5" />
  </svg>
);
export const IconPlay = ({ size, className }: P) => (
  <svg {...base(size)} className={className}>
    <path d="M7 4.8v14.4a1 1 0 0 0 1.5.9l11.3-7.2a1 1 0 0 0 0-1.7L8.5 3.9A1 1 0 0 0 7 4.8Z" />
  </svg>
);
export const IconTrophy = ({ size, className }: P) => (
  <svg {...base(size)} className={className}>
    <path d="M8 4h8v5a4 4 0 0 1-8 0V4Z" />
    <path d="M8 6H4.5a3 3 0 0 0 3.6 4M16 6h3.5a3 3 0 0 1-3.6 4M12 13v4M8.5 20.5h7M9.5 17h5v3.5h-5z" />
  </svg>
);
export const IconLock = ({ size, className }: P) => (
  <svg {...base(size)} className={className}>
    <rect x="4.5" y="10.5" width="15" height="10" rx="3" />
    <path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" />
  </svg>
);
export const IconTrash = ({ size, className }: P) => (
  <svg {...base(size)} className={className}>
    <path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13" />
  </svg>
);
export const IconEdit = ({ size, className }: P) => (
  <svg {...base(size)} className={className}>
    <path d="M4 20h4L19 9l-4-4L4 16v4Z" />
  </svg>
);
export const IconMoon = ({ size, className }: P) => (
  <svg {...base(size)} className={className}>
    <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z" />
  </svg>
);
export const IconPill = ({ size, className }: P) => (
  <svg {...base(size)} className={className}>
    <rect x="3" y="8.5" width="18" height="7" rx="3.5" transform="rotate(-35 12 12)" />
    <path d="m9.2 8 5.6 8" />
  </svg>
);
