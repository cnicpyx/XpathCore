// Geometric icons used by the toolbar, the inspector and the settings page.
export const logo = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
<rect width="32" height="32" rx="8" fill="#6546E8"/>
<path d="M6.5 12V8.5q0-2 2-2H14M20 6.5h3.5q2 0 2 2V13M6.5 19v4.5q0 2 2 2H13" fill="none" stroke="#FFF" stroke-linecap="round" stroke-width="2.6"/>
<path d="M12 12.9q-.45-1.3 1-1L26 17q1.25.57-.03 1.14l-5 1.68 4.74 4.73a.8.8 0 0 1 0 1.1l-1.07 1.07a.8.8 0 0 1-1.1 0l-4.77-4.75-1.5 4.36q-.56 1.42-1.09 0Z" fill="#FFF"/>
</svg>`;

const paths = {
  pick: 'M4 10V5a1 1 0 0 1 1-1h5m5 0h4a1 1 0 0 1 1 1v5M4 15v4a1 1 0 0 0 1 1h5M9 9l12 4-5 2-2 5zM16 15l5 6',
  close: 'M6 6l12 12M6 18 18 6',
  fold: 'M5 12h14',
  unfold: 'M5 12h14M12 5v14',
  copy: 'M10 9h9a2 2 0 0 1 2 2v9a1 1 0 0 1-1 1h-10a1 1 0 0 1-1-1V10a1 1 0 0 1 1-1ZM15 5V4a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h1',
  history:'M3 11a9 9 0 1 1 2 7M3 5v6h6m3-4v5l3 2',
  parent:'M18 20v-6a3 3 0 0 0-3-3H4m6-6-6 6 6 6',
  prev:'m14.5 6-6 6 6 6',
  next:'m9.5 6 6 6-6 6',
  down:'m6 9 6 6 6-6',
  up:'m6 15 6-6 6 6',
  table:'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM3 9h18M3 14.5h18M10 9v11',
  code:'m7 7-5 5 5 5m10-10 5 5-5 5M14.5 4l-5 16',
  download:'M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4',
  tune:'M3 7h3m4 0h11M3 17h11m4 0h3M6 7a2 2 0 1 0 4 0 2 2 0 1 0-4 0m8 10a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  check:'m4 12 5 5L20 6',
  settings:'m10 3 4 0 .7 2.2 2 .9L19 5.5l2 3.5-1.7 1.6v2.8L21 15l-2 3.5-2.3-.6-2 .9L14 21h-4l-.7-2.2-2-.9-2.3.6L3 15l1.7-1.6v-2.8L3 9l2-3.5 2.3.6 2-.9ZM12 9a3 3 0 1 1 0 6 3 3 0 1 1 0-6',
  spark:'m10 4 2.3 6.7L19 13l-6.7 2.3L10 22l-2.3-6.7L1 13l6.7-2.3ZM19 2v6m-3-3h6',
  expand:'M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5',
};
export function icon(name, size=16) {
  return `<svg aria-hidden="true" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
}
