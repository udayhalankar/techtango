// client/src/shell/LayoutSwitchMenu.jsx
// Menu items for choosing the layout. Used by the AppShell settings menu and
// by the classic Navbar's settings button.
import React from "react";
import { ListSubheader, MenuItem, ListItemIcon, ListItemText } from "@mui/material";
import CheckIcon from "@mui/icons-material/Check";
import { useLayoutMode } from "./layoutMode";

const OPTIONS = [
  { mode: "shell", label: "AppShell", hint: "Module tabs, side menu, status strip" },
  { mode: "classic", label: "Classic", hint: "The original top bar and footer" },
];

// Returns an array (not a Fragment) because MUI Menu does not accept Fragments as children.
export function layoutSwitchItems({ mode, setMode, onDone }) {
  return [
    <ListSubheader key="hdr" sx={{ lineHeight: "32px", fontSize: 11, fontWeight: 600, letterSpacing: "0.08em" }}>
      LAYOUT
    </ListSubheader>,
    ...OPTIONS.map((o) => (
      <MenuItem
        key={o.mode}
        selected={mode === o.mode}
        onClick={() => { onDone?.(); if (mode !== o.mode) setMode(o.mode); }}
      >
        <ListItemIcon sx={{ minWidth: 28 }}>{mode === o.mode ? <CheckIcon fontSize="small" /> : null}</ListItemIcon>
        <ListItemText primary={o.label} secondary={o.hint} primaryTypographyProps={{ fontSize: 13 }} secondaryTypographyProps={{ fontSize: 11 }} />
      </MenuItem>
    )),
  ];
}

export function useLayoutSwitchItems(onDone) {
  const { mode, setMode } = useLayoutMode();
  return layoutSwitchItems({ mode, setMode, onDone });
}
