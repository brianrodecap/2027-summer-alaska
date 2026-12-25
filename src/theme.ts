import {
  createTheme,
  type PaletteColor,
  type PaletteColorOptions,
  type PaletteMode,
  type PaletteOptions,
  type Theme,
} from '@mui/material/styles';
import type {} from '@mui/x-date-pickers/themeAugmentation';

// The logo's navy and cream: the dark palette's, and the same in light and dark on
// the date strip.
export const BRAND_NAVY = '#14263a';
export const BRAND_CREAM = '#ece2cf';

// Custom dark palette, landed on after exploring several directions: a Dorothy Waugh
// WPA national-park-poster combination (steel-blue / terracotta / mustard-gold), adapted to
// a dark ground rather than Waugh's original cream lithograph paper. Replaces the site's
// original stock MD3 "Material You" purple baseline (the light palette further below is the
// same Waugh combination on its original cream lithograph paper). MUI's PaletteColor has no
// MD3-style "container"/"on-container" pair built in, so it's added via module augmentation
// below to keep that tone-pair idea — the alt scenario track uses `error` as its color (see
// ScenarioTabsSection's existing primary/error semantic mapping), so `error` below is the
// mustard-gold, not a literal warning red.
const touchFieldText = {
  styleOverrides: { root: { '@media (pointer: coarse)': { fontSize: 16 } } },
};

export interface ConditionsPalette {
  moon: string; // violet: AI drafts and the route planner's draft line
  elevation: string; // terrain brown — distinct from every weather color
  alertExtreme: string; // NWS "Extreme": reds nothing else on the site uses,
  alertSevere: string; // since no other reading says "this can hurt someone"
}

declare module '@mui/material/styles' {
  interface PaletteColor {
    container: string;
    onContainer: string;
  }
  interface SimplePaletteColorOptions {
    container?: string;
    onContainer?: string;
  }
  interface Palette {
    tertiary: PaletteColor;
    // Headline accent: every h4 (via `typography` below) plus day titles (an h6
    // override in DayHeader — a theme-wide h6 color would also reach every
    // DialogTitle). A brighter sibling of `error`'s mustard-gold, kept as its
    // own role so headline color isn't tied to the alt-scenario semantic that
    // `error` carries.
    gold: PaletteColor;
    surfaceContainer: {
      lowest: string;
      low: string;
      DEFAULT: string;
      high: string;
      highest: string;
    };
    // Fixed, domain-meaningful accents for the day list's live-conditions icons
    // (elevation lines, drafts) and the top severities of an NWS alert.
    // Not tied to primary/secondary/error's scenario semantics — each names what
    // the color *depicts* (night violet, terrain brown), so each mode can tune its
    // own value where the other's would be illegible on its ground.
    conditions: ConditionsPalette;
    // The route planner's variant line colors: direct, then the scenic ones in
    // turn. Brighter than primary so side-by-side lines stay apart on a map.
    routeVariants: [string, string, string];
  }
  interface PaletteOptions {
    tertiary?: PaletteColorOptions & { container?: string; onContainer?: string };
    gold?: PaletteColorOptions;
    conditions?: ConditionsPalette;
    routeVariants?: [string, string, string];
    surfaceContainer?: {
      lowest: string;
      low: string;
      DEFAULT: string;
      high: string;
      highest: string;
    };
  }
}

const DARK_SECONDARY = {
  main: '#c96b48',
  contrastText: '#fff6f1',
  container: '#3d1f12',
  onContainer: '#f5d8c8',
};

// Primary as text (`primary.light`). The dark palette's `main` is too dim to read on
// its grounds, above all a dialog's; the light palette's `main` already reads on cream.
const PRIMARY_TEXT: Record<PaletteMode, string> = { dark: '#9cc0e4', light: '#2f5f8f' };

const DARK_PALETTE: PaletteOptions = {
  primary: {
    main: '#3f6f9e',
    light: PRIMARY_TEXT.dark,
    contrastText: '#eaf3fb',
    container: BRAND_NAVY,
    onContainer: '#cfe0f0',
  },
  secondary: DARK_SECONDARY,
  error: {
    main: '#e0a83a',
    contrastText: '#2e2013',
    container: '#3d2e08',
    onContainer: '#fbe6b8',
  },
  tertiary: DARK_SECONDARY as PaletteColor,
  gold: {
    main: '#f2c14e',
  },
  conditions: {
    moon: '#9575cd',
    elevation: '#8d6e63',
    alertExtreme: '#c62828',
    alertSevere: '#e64a19',
  },
  routeVariants: ['#4da3ff', '#ffc94d', '#2dd4bf'],
  background: {
    default: '#1a140c',
    paper: '#221a10',
  },
  text: {
    primary: BRAND_CREAM,
    secondary: '#a89880',
  },
  divider: '#4a3d28',
  surfaceContainer: {
    lowest: '#120d08',
    low: '#1a140c',
    DEFAULT: '#201810',
    high: '#281f14',
    highest: '#332a1c',
  },
};

// Cream-paper counterpart to DARK_PALETTE: same hue families (steel-blue primary,
// terracotta secondary, mustard `error`/`gold`) so scenario tracks and headlines keep their
// meaning across modes, but the mid-tone accents are deepened so text set in them
// (alt-scenario labels, day titles, h4 headlines) still reads on a light ground — the dark
// palette's brighter mustard would wash out on cream.
const LIGHT_SECONDARY = {
  main: '#b5562f',
  contrastText: '#ffffff',
  container: '#f6ddd0',
  onContainer: '#4a200e',
};

const LIGHT_PALETTE: PaletteOptions = {
  primary: {
    main: '#2f5f8f',
    light: PRIMARY_TEXT.light,
    contrastText: '#ffffff',
    container: '#d6e6f4',
    onContainer: '#12293f',
  },
  secondary: LIGHT_SECONDARY,
  error: {
    main: '#8a5f06',
    contrastText: '#ffffff',
    container: '#fbe6b8',
    onContainer: '#3d2e08',
  },
  tertiary: LIGHT_SECONDARY as PaletteColor,
  gold: {
    main: '#96690a',
  },
  // Dark palette's accents, deepened where they'd wash out on cream.
  conditions: {
    moon: '#6a4fb0',
    elevation: '#7a5a4e',
    alertExtreme: '#b71c1c',
    alertSevere: '#c43e12',
  },
  routeVariants: ['#1565c0', '#b77900', '#00796b'],
  background: {
    default: '#f6efe0',
    paper: '#fffaf0',
  },
  text: {
    primary: '#2b2216',
    secondary: '#6b5c44',
  },
  divider: '#dccfb4',
  surfaceContainer: {
    lowest: '#fffdf7',
    low: '#faf4e6',
    DEFAULT: '#f6efe0',
    high: '#efe6d1',
    highest: '#e8dcc2',
  },
};

const PALETTES: Record<PaletteMode, PaletteOptions> = {
  light: LIGHT_PALETTE,
  dark: DARK_PALETTE,
};

function buildTheme(mode: PaletteMode) {
  const primaryText = PRIMARY_TEXT[mode];
  const selectedText = { '&.Mui-selected': { color: primaryText } };
  return createTheme({
    palette: { mode, ...PALETTES[mode] },
    shape: {
      borderRadius: 12, // --md-sys-shape-corner-medium
    },
    typography: (palette) => ({
      fontFamily: "'Lato', sans-serif",
      // Small, light type for phone screens. MUI scales every variant by fontSize / 14
      // (body1 is 16px at the default 14), so 12.25 puts body1 at 14px.
      fontSize: 12.25,
      // Lato ships 100/300/400/700 only (index.html loads 300/400/700), so every role is
      // pinned to a loaded weight: h1/h2 don't drop to Hairline, and Medium (h6, buttons,
      // overlines) goes straight to 700 rather than letting 500 fall back to 400.
      fontWeightLight: 300,
      fontWeightRegular: 400,
      fontWeightMedium: 700,
      fontWeightBold: 700,
      h4: { color: palette.gold.main },
    }),
    components: {
      // iOS zooms the page to a focused field whose text is under 16px, and leaves it
      // zoomed, so on touch screens every field's text is 16px.
      MuiInputBase: touchFieldText,
      MuiPickersInputBase: touchFieldText,
      // Dialogs keep the site's own paper color; MUI lightens a raised surface in dark mode.
      // A phone has little width to spare for fields or a calendar, so their margins shrink.
      // An 'xs' dialog keeps its own width cap.
      MuiDialog: {
        styleOverrides: {
          paper: ({ theme, ownerState }) => ({
            backgroundImage: 'none',
            // Keeps a full-screen dialog's foot out of the phone's swipe-up strip.
            ...(ownerState.fullScreen && { paddingBottom: 'env(safe-area-inset-bottom)' }),
            ...(!ownerState.fullScreen &&
              ownerState.maxWidth !== 'xs' && {
                [theme.breakpoints.down('sm')]: {
                  margin: theme.spacing(4, 1),
                  maxWidth: `calc(100% - ${theme.spacing(2)})`,
                  ...(ownerState.fullWidth && { width: `calc(100% - ${theme.spacing(2)})` }),
                },
              }),
          }),
        },
      },
      // Native <button>s opt out of font inheritance by default (the
      // browser's own UA stylesheet, not an MUI choice) — MUI's CssBaseline
      // resets html/body but never touches form controls, so every
      // ButtonBase-based component (Button, IconButton, a day-list row's own
      // clickable ButtonBase) silently falls back to the browser's default
      // Arial instead of this theme's Lato. Invisible where a button
      // only ever holds Typography children (which set their own explicit
      // font), but it skews the button's own layout metrics, so text sits
      // differently in a ButtonBase than in a plain Box with the same Typography.
      MuiButtonBase: {
        styleOverrides: {
          root: {
            font: 'inherit',
          },
        },
      },
      // Primary text and icon buttons use its `light` tone; fills and outlines keep `main`.
      MuiButton: {
        styleOverrides: {
          root: {
            variants: [
              {
                props: { color: 'primary' },
                style: {
                  '--variant-textColor': primaryText,
                  '--variant-outlinedColor': primaryText,
                },
              },
            ],
          },
        },
      },
      MuiIconButton: {
        styleOverrides: {
          root: { variants: [{ props: { color: 'primary' }, style: { color: primaryText } }] },
        },
      },
      MuiToggleButton: {
        styleOverrides: {
          root: {
            variants: [
              { props: { color: 'primary' }, style: { '&.Mui-selected': { color: primaryText } } },
            ],
          },
        },
      },
      MuiTab: { styleOverrides: { root: selectedText } },
      MuiBottomNavigationAction: { styleOverrides: { root: selectedText } },
      MuiFormLabel: {
        styleOverrides: { root: { '&.Mui-focused:not(.Mui-error)': { color: primaryText } } },
      },
      MuiLink: { defaultProps: { color: 'primary.light', underline: 'none' } },
    },
  });
}

// Both themes are built once up front: the active one follows the user's color-mode
// preference (ThemePreferenceProvider), and the trip hero pins THEMES.dark under its
// photo overlay regardless of mode.
export const THEMES: Record<PaletteMode, Theme> = {
  light: buildTheme('light'),
  dark: buildTheme('dark'),
};
