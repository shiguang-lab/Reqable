// macOS-native single-direction resize cursors (AppKit |▶, ◀|, ⫟, ⫠)
// WebKit maps CSS e-resize/w-resize to a bidirectional ↔ arrow, so single-direction
// clamping uses an exact macOS-styled SVG cursor with crisp white halo + dark core.

const svgDataUri = (svg: string) =>
  `url("data:image/svg+xml,${encodeURIComponent(svg.replace(/\s+/g, ' ').trim())}") 12 12`;

const RESIZE_RIGHT_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
  <rect x="8.2" y="4.5" width="2.6" height="15" rx="1.3" fill="#111111" stroke="#ffffff" stroke-width="1.4"/>
  <path d="M13.3 8.1L19.6 12L13.3 15.9Z" fill="#111111" stroke="#ffffff" stroke-width="1.4" stroke-linejoin="round"/>
</svg>`;

const RESIZE_LEFT_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
  <rect x="13.2" y="4.5" width="2.6" height="15" rx="1.3" fill="#111111" stroke="#ffffff" stroke-width="1.4"/>
  <path d="M10.7 8.1L4.4 12L10.7 15.9Z" fill="#111111" stroke="#ffffff" stroke-width="1.4" stroke-linejoin="round"/>
</svg>`;

const RESIZE_DOWN_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
  <rect x="4.5" y="8.2" width="15" height="2.6" rx="1.3" fill="#111111" stroke="#ffffff" stroke-width="1.4"/>
  <path d="M8.1 13.3L12 19.6L15.9 13.3Z" fill="#111111" stroke="#ffffff" stroke-width="1.4" stroke-linejoin="round"/>
</svg>`;

const RESIZE_UP_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
  <rect x="4.5" y="13.2" width="15" height="2.6" rx="1.3" fill="#111111" stroke="#ffffff" stroke-width="1.4"/>
  <path d="M8.1 10.7L12 4.4L15.9 10.7Z" fill="#111111" stroke="#ffffff" stroke-width="1.4" stroke-linejoin="round"/>
</svg>`;

export const CURSOR_RESIZE_RIGHT = `${svgDataUri(RESIZE_RIGHT_SVG)}, e-resize`;
export const CURSOR_RESIZE_LEFT = `${svgDataUri(RESIZE_LEFT_SVG)}, w-resize`;
export const CURSOR_RESIZE_DOWN = `${svgDataUri(RESIZE_DOWN_SVG)}, s-resize`;
export const CURSOR_RESIZE_UP = `${svgDataUri(RESIZE_UP_SVG)}, n-resize`;
export const CURSOR_COL_RESIZE = 'col-resize';
export const CURSOR_ROW_RESIZE = 'row-resize';
