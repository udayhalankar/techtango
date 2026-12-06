// client/src/shell/ui.jsx
// Building blocks for pages in the AppShell layout, modelled on the AUGMIS
// platform console: near-full-width workspace, flat 1px-bordered panels with
// almost square corners, KPI strips and catalogue cards (Marketplace).
import React from "react";
import { Link as RouterLink } from "react-router-dom";
import { Box, Button, InputAdornment, TextField, Typography } from "@mui/material";
import SearchIcon from "@mui/icons-material/Search";

export const SHELL_UI = {
  border: "#d9e0e5",
  divider: "#e6ebef",
  radius: "5px",
  text: "#203a50",
  muted: "#60778a",
  surface: "#ffffff",
  pagePx: { xs: 2, md: 3.5 },
};

// The page area: small margins left and right, nothing else.
export function ShellPage({ children, sx }) {
  return (
    <Box sx={{ px: SHELL_UI.pagePx, py: 3, color: SHELL_UI.text, ...sx }}>{children}</Box>
  );
}

// Eyebrow · title · description, actions on the right (Control Center header).
export function ShellPageHeader({ eyebrow, title, description, actions }) {
  return (
    <Box
      sx={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 2, mb: 3,
        flexDirection: { xs: "column", sm: "row" } }}
    >
      <Box sx={{ minWidth: 0 }}>
        {eyebrow && (
          <Typography sx={{ fontSize: 12, letterSpacing: "0.06em", color: SHELL_UI.muted, textTransform: "uppercase" }}>
            {eyebrow}
          </Typography>
        )}
        <Typography component="h1" sx={{ mt: 0.25, fontSize: { xs: 26, md: 32 }, fontWeight: 500, letterSpacing: "-0.015em",
          lineHeight: 1.2, color: SHELL_UI.text }}>
          {title}
        </Typography>
        {description && (
          <Typography sx={{ mt: 0.75, fontSize: 14, color: SHELL_UI.muted }}>{description}</Typography>
        )}
      </Box>
      {actions && <Box sx={{ display: "flex", gap: 1, alignItems: "center", flexShrink: 0 }}>{actions}</Box>}
    </Box>
  );
}

// A row of KPI cells sharing one border (Control Center).
// Separate KPI cards in a row (Home work items). dense: about 20% shorter.
export function StatStrip({ items, dense = true }) {
  return (
    <Box
      sx={{
        display: "grid",
        gap: 2,
        gridTemplateColumns: { xs: "1fr", sm: "repeat(2, minmax(0, 1fr))", lg: `repeat(${items.length}, minmax(0, 1fr))` },
        mb: 3.5,
      }}
    >
      {items.map((it) => {
        const linked = Boolean(it.to);
        return (
          <Box
            key={it.label}
            component={linked ? RouterLink : "div"}
            to={it.to}
            sx={{ px: 3, py: dense ? 2 : 3, textDecoration: "none", color: "inherit", minWidth: 0,
              bgcolor: SHELL_UI.surface, border: `1px solid ${SHELL_UI.border}`, borderRadius: SHELL_UI.radius,
              transition: "border-color .15s ease",
              "&:hover": linked ? { borderColor: "#9fb7cc", textDecoration: "none" } : undefined }}
          >
            <Typography sx={{ fontSize: 12, letterSpacing: "0.06em", color: SHELL_UI.muted, textTransform: "uppercase" }}>
              {it.label}
            </Typography>
            <Typography sx={{ mt: dense ? 0.75 : 1, fontSize: dense ? 30 : 34, fontWeight: 500, lineHeight: 1.1, color: it.color || SHELL_UI.text }}>
              {it.value}
            </Typography>
            {it.caption && <Typography sx={{ mt: dense ? 0.75 : 1.25, fontSize: 13, color: SHELL_UI.muted }}>{it.caption}</Typography>}
          </Box>
        );
      })}
    </Box>
  );
}

// A panel with a header row and a divider (Platform Activity, Runtime Health).
// plain: heading only, content straight on the page (Marketplace card lists).
export function Section({ title, subtitle, action, children, bodySx, sx, plain = false }) {
  if (plain) {
    return (
      <Box sx={{ mb: 3.5, ...sx }}>
        <Box sx={{ display: "flex", alignItems: "flex-end", gap: 2, mb: 2 }}>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography component="h2" sx={{ fontSize: 19, fontWeight: 600, color: SHELL_UI.text }}>{title}</Typography>
            {subtitle && <Typography sx={{ fontSize: 13.5, color: SHELL_UI.muted, mt: 0.25 }}>{subtitle}</Typography>}
          </Box>
          {action}
        </Box>
        {children}
      </Box>
    );
  }
  return (
    <Box sx={{ bgcolor: SHELL_UI.surface, border: `1px solid ${SHELL_UI.border}`, borderRadius: SHELL_UI.radius, mb: 3.5,
      display: "flex", flexDirection: "column", ...sx }}>
      <Box sx={{ px: 3, py: 2.25, borderBottom: `1px solid ${SHELL_UI.border}`, display: "flex", alignItems: "center", gap: 2 }}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography component="h2" sx={{ fontSize: 17, fontWeight: 600, color: SHELL_UI.text }}>{title}</Typography>
          {subtitle && <Typography sx={{ fontSize: 13, color: SHELL_UI.muted, mt: 0.25 }}>{subtitle}</Typography>}
        </Box>
        {action}
      </Box>
      <Box sx={{ p: 3, flex: 1, ...bodySx }}>{children}</Box>
    </Box>
  );
}

// Label · value rows with a status on the right (Runtime Health).
export function KeyValueRows({ rows }) {
  return (
    <Box>
      {rows.map((r, i) => (
        <Box key={r.label} sx={{ display: "flex", alignItems: "center", gap: 2, py: 1.25,
          borderTop: i ? `1px solid ${SHELL_UI.divider}` : "none" }}>
          <Typography sx={{ flex: 1, fontSize: 14, color: SHELL_UI.text }}>{r.label}</Typography>
          <Typography sx={{ fontSize: 14, fontWeight: 600, color: r.color || SHELL_UI.text }}>{r.value}</Typography>
        </Box>
      ))}
    </Box>
  );
}

const TONES = {
  good: { color: "#1f6f43", border: "#8cc5a3" },
  info: { color: "#0663b6", border: "#9cc4ea" },
  warn: { color: "#8a4b00", border: "#f0c58c" },
  bad: { color: "#a52a1f", border: "#efa59c" },
  neutral: { color: "#4f6577", border: "#c9d3db" },
};

export function StatusChip({ label, tone = "good" }) {
  const t = TONES[tone] || TONES.neutral;
  return (
    <Box component="span" sx={{ display: "inline-flex", alignItems: "center", px: 1.1, py: 0.25, fontSize: 12, whiteSpace: "nowrap",
      color: t.color, border: `1px solid ${t.border}`, borderRadius: 999, bgcolor: "#fff", flexShrink: 0 }}>
      {label}
    </Box>
  );
}

// Catalogue card (Marketplace): title, status, code line, description;
// a grid of labelled facts; a footer with a note and the main action.
export function AppCard({ icon, title, status, statusTone, code, description, meta = [], note, noteColor, actionLabel = "Open",
  to, onAction, topRight, minHeight, statusInFooter = false }) {
  const ActionButton = (
    <Button
      size="small"
      variant="contained"
      disableElevation
      component={to ? RouterLink : "button"}
      to={to}
      onClick={onAction}
      sx={{ borderRadius: "3px", px: 2, fontWeight: 600, textTransform: "none", flexShrink: 0 }}
    >
      {actionLabel}
    </Button>
  );
  return (
    <Box sx={{ position: "relative", bgcolor: SHELL_UI.surface, border: `1px solid ${SHELL_UI.border}`, borderRadius: SHELL_UI.radius,
      display: "flex", flexDirection: "column", minWidth: 0, minHeight, height: "100%",
      transition: "border-color .15s ease", "&:hover": { borderColor: "#9fb7cc" } }}>
      <Box sx={{ px: 3, pt: 2.5, pb: 2.25 }}>
        <Box sx={{ display: "flex", alignItems: "flex-start", gap: 1.5 }}>
          {icon && (
            <Box sx={{ width: 36, height: 36, borderRadius: SHELL_UI.radius, display: "grid", placeItems: "center", flexShrink: 0,
              bgcolor: "#eef5fc", color: "#0879df", "& svg": { fontSize: 20 } }}>
              {icon}
            </Box>
          )}
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography sx={{ fontSize: 17, fontWeight: 600, lineHeight: 1.3, color: SHELL_UI.text,
              display: "-webkit-box", WebkitBoxOrient: "vertical", WebkitLineClamp: 2, overflow: "hidden" }}>
              {title}
            </Typography>
            {code && (
              <Typography noWrap sx={{ mt: 0.5, fontSize: 12, color: SHELL_UI.muted, fontFamily: "ui-monospace, Consolas, monospace" }}>
                {code}
              </Typography>
            )}
          </Box>
          {status && !statusInFooter && <StatusChip label={status} tone={statusTone} />}
          {topRight}
        </Box>
        {description && (
          <Typography sx={{ mt: 1.5, fontSize: 13.5, lineHeight: 1.55, color: "#40566b",
            display: "-webkit-box", WebkitBoxOrient: "vertical", WebkitLineClamp: 2, overflow: "hidden" }}>
            {description}
          </Typography>
        )}
      </Box>

      {meta.length > 0 && (
        <Box sx={{ px: 3, py: 2, borderTop: `1px solid ${SHELL_UI.border}`, display: "grid",
          gridTemplateColumns: "repeat(2, minmax(0, 1fr))", columnGap: 2, rowGap: 1.5 }}>
          {meta.map((m) => (
            <Box key={m.label} sx={{ minWidth: 0 }}>
              <Typography sx={{ fontSize: 11, letterSpacing: "0.06em", color: SHELL_UI.muted, textTransform: "uppercase" }}>
                {m.label}
              </Typography>
              <Typography noWrap sx={{ fontSize: 13.5, fontWeight: 600, color: SHELL_UI.text }}>{m.value ?? "—"}</Typography>
            </Box>
          ))}
        </Box>
      )}

      <Box sx={{ flex: 1 }} />
      <Box sx={{ px: 3, py: 1.75, borderTop: `1px solid ${SHELL_UI.border}`, display: "flex", alignItems: "center", gap: 2 }}>
        {status && statusInFooter && <StatusChip label={status} tone={statusTone} />}
        <Typography noWrap sx={{ flex: 1, fontSize: 13, color: noteColor || SHELL_UI.muted, fontWeight: noteColor ? 600 : 400 }}>{note}</Typography>
        {(to || onAction) && ActionButton}
      </Box>
    </Box>
  );
}

// Grid for AppCards: 1 / 2 / 3 / 4 columns.
export function CardGrid({ children, sx }) {
  return (
    <Box sx={{ display: "grid", gap: 2.5,
      gridTemplateColumns: { xs: "1fr", sm: "repeat(2, minmax(0, 1fr))", lg: "repeat(3, minmax(0, 1fr))", xl: "repeat(4, minmax(0, 1fr))" },
      ...sx }}>
      {children}
    </Box>
  );
}

// Two or more options side by side (Inbox / Outbox). tabs: [{ key, label, active, onClick }]
export function SegmentedTabs({ tabs }) {
  return (
    <Box role="tablist" sx={{ display: "inline-flex", border: `1px solid ${SHELL_UI.border}`, borderRadius: "3px",
      bgcolor: "#ffffff", overflow: "hidden", flexShrink: 0 }}>
      {tabs.map((tab, i) => (
        <Box
          key={tab.key || tab.label}
          component="button"
          type="button"
          role="tab"
          aria-selected={Boolean(tab.active)}
          onClick={tab.onClick}
          sx={{
            minWidth: 88, px: 2, py: 0.9, border: 0, whiteSpace: "nowrap", cursor: "pointer", fontFamily: "inherit", fontSize: 13,
            borderLeft: i ? `1px solid ${SHELL_UI.border}` : 0,
            fontWeight: tab.active ? 600 : 500,
            color: tab.active ? "#ffffff" : SHELL_UI.text,
            bgcolor: tab.active ? "#0879df" : "transparent",
            "&:hover": { bgcolor: tab.active ? "#0879df" : "#f2f7fc" },
          }}
        >
          {tab.label}
        </Box>
      ))}
    </Box>
  );
}

// Full-width search in its own panel (Marketplace). start: optional content on the left (e.g. a primary button).
export function SearchPanel({ value, onChange, placeholder = "Search", start }) {
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 2, flexWrap: { xs: "wrap", sm: "nowrap" }, p: 2.5, mb: 2.5,
      bgcolor: SHELL_UI.surface, border: `1px solid ${SHELL_UI.border}`, borderRadius: SHELL_UI.radius }}>
      {start}
      <TextField
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        size="small"
        fullWidth
        inputProps={{ "aria-label": placeholder }}
        sx={{ "& .MuiOutlinedInput-root": { height: 44, borderRadius: "3px", fontSize: 14, bgcolor: "#fff" } }}
        InputProps={{
          startAdornment: (
            <InputAdornment position="start">
              <SearchIcon sx={{ color: SHELL_UI.muted }} />
            </InputAdornment>
          ),
        }}
      />
    </Box>
  );
}
