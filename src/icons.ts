/** Hand-drawn 24×24 SVG icon set for the HUD (stroke = currentColor). */
const P: Record<string, string> = {
  menu: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  reset: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
  hint: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.6 10.8c.6.5 1 1.2 1 2V16h5.2v-.2c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z"/>',
  water: '<path d="M2 8h10a5 5 0 0 1 5 5v2"/><path d="M2 5v6"/><path d="M8 8V4.5M5.5 4.5h5"/><path d="M14.5 15h5"/><path d="M17 18s-2 2.3-2 3.6a2 2 0 0 0 4 0c0-1.3-2-3.6-2-3.6z" fill="currentColor"/>',
  drain: '<path d="M4 4h16"/><path d="M6 4v3a6 6 0 0 0 12 0V4"/><path d="M12 13v3a3 3 0 0 0 3 3h5"/><path d="M8 20h2"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  sound: '<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>',
  mute: '<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="m17 9 5 6m0-6-5 6"/>',
  tee: '<path d="M3 8h18v6H3z"/><path d="M9 14v7h6v-7"/><path d="M5 8v6M19 8v6M9 19h6"/>',
  valve: '<path d="M3 9v10l18-10v10z"/><path d="M12 14V5M8 5h8"/>',
  meter: '<circle cx="12" cy="12" r="8"/><path d="m12 12 4-3"/><path d="M8 16h8"/><path d="M2 12h2M20 12h2"/>',
  pump: '<path d="M13 2 5 13h6l-1 9 8-11h-6z"/>',
  remove: '<path d="m6 6 12 12M18 6 6 18"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/><path d="M12 14v3"/>',
  wrench: '<path d="M14.7 6.3a4 4 0 0 0 5 5l-9.4 9.4a2.1 2.1 0 0 1-3-3z"/><path d="M14.7 6.3 17 4a4 4 0 0 1 3 3l-2.3 2.3"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  next: '<path d="M5 12h13M13 6l6 6-6 6"/>',
  check: '<path d="m4 12.5 5 5L20 6.5"/>',
  warn: '<path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17v.5"/>',
  dot: '<circle cx="12" cy="12" r="5"/>',
  tap: '<path d="M2 9h10a5 5 0 0 1 5 5v3"/><path d="M2 6v6"/><path d="M8 9V5M5.5 5h5"/><path d="M14.5 17h5"/>',
  sandbox: '<path d="M3 21h18"/><path d="M5 21V10l7-6 7 6v11"/><path d="M10 21v-6h4v6"/>',
  star: '<path d="m12 2.8 2.8 5.9 6.4.8-4.7 4.5 1.2 6.4L12 17.3l-5.7 3.1 1.2-6.4-4.7-4.5 6.4-.8z"/>',
  wall: '<path d="M3 5h18v14H3z"/><path d="M3 9.7h18M3 14.3h18M9 5v4.7M15 5v4.7M6 9.7v4.6M12 9.7v4.6M18 9.7v4.6M9 14.3V19M15 14.3V19"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17v.5"/>',
};

export function icon(name: string, cls = ''): string {
  const fill = name === 'star' || name === 'pump' ? ' fill="currentColor"' : '';
  return `<svg class="ico ${cls}" viewBox="0 0 24 24" aria-hidden="true"${fill}>${P[name] ?? ''}</svg>`;
}

/** Button inner HTML: icon + optional label. */
export function btn(name: string, label?: string): string {
  return icon(name) + (label ? `<span>${label}</span>` : '');
}
