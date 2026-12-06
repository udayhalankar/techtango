// client/src/shell/navyTheme.js
// MUI side of the "navy" skin (see shell/skin.js, shell/navy.css): Segoe UI and
// one navy primary. AppShell nests it around the signed-in pages, so dialogs
// and menus opened from them get it too. Other skins use the app theme as is.
import { createTheme } from "@mui/material/styles";

export const NAVY_FONT =
  '"Segoe UI Variable Text", "Segoe UI", system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif';

const VARIANTS = ["h1", "h2", "h3", "h4", "h5", "h6", "subtitle1", "subtitle2", "body1", "body2", "button", "caption", "overline"];

export function navyTheme(outer) {
  return createTheme(outer, {
    // Each variant carries its own fontFamily, so all of them are replaced.
    typography: {
      fontFamily: NAVY_FONT,
      ...Object.fromEntries(VARIANTS.map((v) => [v, { fontFamily: NAVY_FONT }])),
    },
    palette: {
      primary: { main: "#2b4896", dark: "#22397a", light: "#5a73b4", contrastText: "#ffffff" },
      background: { default: "#f1f4fa", paper: "#ffffff" },
      text: { primary: "#14203f", secondary: "#5b6072" },
    },
  });
}

export const sameTheme = (outer) => outer;
