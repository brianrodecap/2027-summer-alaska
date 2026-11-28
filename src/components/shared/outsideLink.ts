// How a link out of the site opens and looks: in a new tab, reading as the text
// around it.
export const OUTSIDE_LINK_PROPS = {
  target: '_blank',
  rel: 'noopener',
  sx: { color: 'inherit', textDecoration: 'none' },
} as const;
