const p = {
  fill: "none",
  stroke: "currentColor",
  "stroke-width": 1.75,
  "stroke-linecap": "round" as const,
  "stroke-linejoin": "round" as const,
  viewBox: "0 0 24 24",
  width: 15,
  height: 15,
  "aria-hidden": true,
};

export const IconSun = () => (
  <svg {...p}><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" /></svg>
);
export const IconMoon = () => (
  <svg {...p}><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" /></svg>
);
export const IconLogOut = () => (
  <svg {...p}><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4m7 14 5-5-5-5m5 5H9" /></svg>
);
export const IconPlus = () => (
  <svg {...p}><path d="M5 12h14m-7-7v14" /></svg>
);
export const IconPencil = () => (
  <svg {...p}><path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z" /></svg>
);
export const IconTrash = () => (
  <svg {...p}><path d="M3 6h18m-2 0v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6m3 0V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" /></svg>
);
export const IconCheck = () => (
  <svg {...p}><path d="M20 6 9 17l-5-5" /></svg>
);
export const IconX = () => (
  <svg {...p}><path d="M18 6 6 18M6 6l12 12" /></svg>
);
export const IconRefresh = () => (
  <svg {...p}><path d="M21 12a9 9 0 1 1-2.64-6.36L21 8m0-5v5h-5" /></svg>
);
export const IconActivity = () => (
  <svg {...p}><path d="M22 12h-4l-3 9L9 3l-3 9H2" /></svg>
);
export const IconAlert = () => (
  <svg {...p}><circle cx="12" cy="12" r="10" /><path d="M12 8v4m0 4h.01" /></svg>
);
