// client/src/shell/ui.jsx
// Building blocks for pages in the AppShell layout, modelled on the AUGMIS
// platform console: near-full-width workspace, flat 1px-bordered panels with
// almost square corners, KPI strips and catalogue cards (Marketplace).
import React from "react";
import { Link as RouterLink } from "react-router-dom";
import { Box, Button, InputAdornment, TextField, Typography } from "@mui/material";
import SearchIcon from "@mui/icons-material/Search";
import { accentVars, useShellSkin } from "./skin";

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
    <Box className="shell-gutter" sx={{ px: SHELL_UI.pagePx, py: 3, color: SHELL_UI.text, ...sx }}>{children}</Box>
  );
}

// Eyebrow · title · description, actions on the right (Control Center header).
// aside: a field on the line of the description, as wide as one card of a four-column grid.
export function ShellPageHeader({ eyebrow, title, description, actions, aside }) {
  return (
    <Box
      className="shell-page-header"
      sx={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 2, mb: 3,
        flexDirection: { xs: "column", sm: "row" } }}
    >
      <Box sx={{ minWidth: 0 }}>
        {eyebrow && (
          <Typography className="shell-eyebrow" sx={{ fontSize: 12, letterSpacing: "0.06em", color: SHELL_UI.muted, textTransform: "uppercase" }}>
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
      {aside && (
        <Box className="shell-toolbar shell-toolbar-plain"
          sx={{ flexShrink: 0, alignSelf: { xs: "stretch", sm: "flex-end" }, width: { xs: "100%", sm: 300, xl: "calc((100% - 60px) / 4)" } }}>
          {aside}
        </Box>
      )}
    </Box>
  );
}

// Separate KPI cards in a row (Home work items). dense: about 20% shorter.
// items: [{ label, value, caption, to, color, Icon, accentKey }]. The icon is hidden in the standard skin.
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
            className="shell-kpi"
            style={accentVars(it.accentKey || it.label)}
            sx={{ position: "relative", px: 3, py: dense ? 2 : 3, textDecoration: "none", color: "inherit", minWidth: 0,
              bgcolor: SHELL_UI.surface, border: `1px solid ${SHELL_UI.border}`, borderRadius: SHELL_UI.radius,
              transition: "border-color .15s ease",
              "&:hover": linked ? { borderColor: "#9fb7cc", textDecoration: "none" } : undefined }}
          >
            {it.Icon && (
              <Box className="shell-kpi-icon shell-card-icon" aria-hidden
                sx={{ display: "none", position: "absolute", top: 14, right: 16, width: 34, height: 34, placeItems: "center",
                  "& svg": { fontSize: 19 } }}>
                <it.Icon />
              </Box>
            )}
            <Typography className="shell-kpi-label" sx={{ fontSize: 12, letterSpacing: "0.06em", color: SHELL_UI.muted, textTransform: "uppercase" }}>
              {it.label}
            </Typography>
            <Typography className={it.color ? "shell-kpi-num" : "shell-kpi-num shell-kpi-value"} sx={{ mt: dense ? 0.75 : 1, fontSize: dense ? 30 : 34, fontWeight: 500, lineHeight: 1.1, color: it.color || SHELL_UI.text }}>
              {it.value}
            </Typography>
            {it.caption && <Typography className="shell-kpi-caption" sx={{ mt: dense ? 0.75 : 1.25, fontSize: 13, color: SHELL_UI.muted }}>{it.caption}</Typography>}
          </Box>
        );
      })}
    </Box>
  );
}

// A panel with a header row and a divider (Platform Activity, Runtime Health).
// plain: heading only, content straight on the page (Marketplace card lists).
export function Section({ title, subtitle, action, children, bodySx, sx, plain = false }) {
  const { skin } = useShellSkin();
  // The navy skin has no bare headings: card lists sit in a panel.
  if (plain && skin === "navy") {
    return <Panel title={title} subtitle={subtitle} action={action} sx={sx}>{children}</Panel>;
  }
  if (plain) {
    return (
      <Box sx={{ mb: 3.5, ...sx }}>
        <Box sx={{ display: "flex", alignItems: "flex-end", gap: 2, mb: 2 }}>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography component="h2" className="shell-section-plain-title" sx={{ fontSize: 19, fontWeight: 600, color: SHELL_UI.text }}>{title}</Typography>
            {subtitle && <Typography sx={{ fontSize: 13.5, color: SHELL_UI.muted, mt: 0.25 }}>{subtitle}</Typography>}
          </Box>
          {action}
        </Box>
        {children}
      </Box>
    );
  }
  return (
    <Box className="shell-section" sx={{ bgcolor: SHELL_UI.surface, border: `1px solid ${SHELL_UI.border}`, borderRadius: SHELL_UI.radius, mb: 3.5,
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
    <Box component="span" className="shell-chip" data-tone={tone} sx={{ display: "inline-flex", alignItems: "center", px: 1.1, py: 0.25, fontSize: 12, whiteSpace: "nowrap",
      color: t.color, border: `1px solid ${t.border}`, borderRadius: 999, bgcolor: "#fff", flexShrink: 0 }}>
      {label}
    </Box>
  );
}

// Catalogue card (Marketplace): title, status, code line, description;
// a grid of labelled facts; a footer with a note and the main action.
// dense: same content, about 30% less height and smaller text.
export function AppCard({ icon, title, status, statusTone, code, description, meta = [], note, noteColor, actionLabel = "Open",
  to, onAction, topRight, minHeight, statusInFooter = false, accentKey, dense = false, newTab = false }) {
  const ActionButton = (
    <Button
      size="small"
      variant="contained"
      disableElevation
      component={to ? RouterLink : "button"}
      to={to}
      {...(to && newTab ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      onClick={onAction}
      sx={{ borderRadius: "3px", px: 2, fontWeight: 600, textTransform: "none", flexShrink: 0, ...(dense ? { fontSize: 12 } : {}) }}
    >
      {actionLabel}
    </Button>
  );
  return (
    <Box className={dense ? "shell-card shell-card-dense" : "shell-card"} style={accentVars(accentKey || title)}
      sx={{ position: "relative", bgcolor: SHELL_UI.surface, border: `1px solid ${SHELL_UI.border}`, borderRadius: SHELL_UI.radius,
      display: "flex", flexDirection: "column", minWidth: 0, minHeight, height: "100%",
      transition: "border-color .15s ease", "&:hover": { borderColor: "#9fb7cc" } }}>
      <Box sx={{ px: 3, pt: dense ? 1.25 : 2.5, pb: dense ? 1 : 2.25 }}>
        <Box sx={{ display: "flex", alignItems: "flex-start", gap: 1.5 }}>
          {icon && (
            <Box className="shell-card-icon" sx={{ width: 36, height: 36, borderRadius: SHELL_UI.radius, display: "grid", placeItems: "center", flexShrink: 0,
              bgcolor: "#eef5fc", color: "#0879df", "& svg": { fontSize: 20 } }}>
              {icon}
            </Box>
          )}
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography className="shell-card-title" sx={{ fontSize: dense ? 14 : 17, fontWeight: 600, lineHeight: 1.3, color: SHELL_UI.text,
              display: "-webkit-box", WebkitBoxOrient: "vertical", WebkitLineClamp: 2, overflow: "hidden" }}>
              {title}
            </Typography>
            {code && (
              <Typography noWrap sx={{ mt: dense ? 0 : 0.5, fontSize: dense ? 11 : 12, lineHeight: dense ? 1.35 : undefined, color: SHELL_UI.muted, fontFamily: "ui-monospace, Consolas, monospace" }}>
                {code}
              </Typography>
            )}
          </Box>
          {status && !statusInFooter && <StatusChip label={status} tone={statusTone} />}
          {topRight}
        </Box>
        {description && (
          <Typography className="shell-card-desc" sx={{ mt: 1.5, fontSize: 13.5, lineHeight: 1.55, color: "#40566b",
            display: "-webkit-box", WebkitBoxOrient: "vertical", WebkitLineClamp: 2, overflow: "hidden" }}>
            {description}
          </Typography>
        )}
      </Box>

      {meta.length > 0 && (
        <Box sx={{ px: 3, py: dense ? 1 : 2, borderTop: `1px solid ${SHELL_UI.border}`, display: "grid",
          gridTemplateColumns: "repeat(2, minmax(0, 1fr))", columnGap: 2, rowGap: dense ? 0.9 : 1.5 }}>
          {meta.map((m) => (
            <Box key={m.label} sx={{ minWidth: 0 }}>
              <Typography sx={{ fontSize: dense ? 9.5 : 11, lineHeight: dense ? 1.3 : undefined, letterSpacing: "0.06em", color: SHELL_UI.muted, textTransform: "uppercase" }}>
                {m.label}
              </Typography>
              <Typography noWrap sx={{ fontSize: dense ? 11.5 : 13.5, lineHeight: dense ? 1.35 : undefined, fontWeight: 600, color: SHELL_UI.text }}>{m.value ?? "—"}</Typography>
            </Box>
          ))}
        </Box>
      )}

      <Box sx={{ flex: 1 }} />
      <Box sx={{ px: 3, py: dense ? 0.75 : 1.75, borderTop: `1px solid ${SHELL_UI.border}`, display: "flex", alignItems: "center", gap: 2 }}>
        {status && statusInFooter && <StatusChip label={status} tone={statusTone} />}
        <Typography noWrap sx={{ flex: 1, fontSize: dense ? 11.5 : 13, color: noteColor || SHELL_UI.muted, fontWeight: noteColor ? 600 : 400 }}>{note}</Typography>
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
    <Box role="tablist" className="shell-segtabs" sx={{ display: "inline-flex", border: `1px solid ${SHELL_UI.border}`, borderRadius: "3px",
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
// plain: no panel around it, and a short search field on the right.
export function SearchPanel({ value, onChange, placeholder = "Search", start, plain = false }) {
  return (
    <Box className={plain ? "shell-search shell-search-plain" : "shell-search"}
      sx={{ display: "flex", alignItems: "center", gap: 2, flexWrap: { xs: "wrap", sm: "nowrap" }, mb: 2.5,
        ...(plain ? { justifyContent: start ? "space-between" : "flex-end" }
          : { p: 2.5, bgcolor: SHELL_UI.surface, border: `1px solid ${SHELL_UI.border}`, borderRadius: SHELL_UI.radius }) }}>
      {start}
      <TextField
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        size="small"
        fullWidth
        inputProps={{ "aria-label": placeholder }}
        sx={{ maxWidth: plain ? { sm: 340 } : undefined,
          "& .MuiOutlinedInput-root": { height: plain ? 38 : 44, borderRadius: "3px", fontSize: plain ? 13 : 14, bgcolor: "#fff" } }}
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

// ---------------------------------------------------------------------------
// Panels for the vibrant and navy skins (modelled on the EPD dashboard "Plan vs actual" and
// "KPI register" sections). Not used in the standard skin: the
// standard skin keeps Section.
// ---------------------------------------------------------------------------
export const PANEL_UI = {
  c: "#2b4896",            // navy
  border: "#cfd6e6",
  headFrom: "#dde2ee",     // navy 16% on white
  headTo: "#f2f4f9",       // navy 6% on white
  title: "#1b2d5d",        // navy 62% on black
  sub: "#3a4b77",
  line: "#e4e7ed",
  th: "#f7f8fa",
  thInk: "#474e5e",
  ink: "#161a24",
  muted: "#6a7183",
  radius: "14px",
};

// Header band: icon tile · title (subtitle) · big count · action. flush: no body padding (tables).
export function Panel({ icon: Icon, title, subtitle, count, countOf, countLabel, action, flush = false, children, sx }) {
  return (
    <Box className="shell-panel" sx={{ bgcolor: "#fff", border: `1px solid ${PANEL_UI.border}`, borderRadius: PANEL_UI.radius,
      boxShadow: "0 1px 2px rgba(18,24,40,.05)", overflow: "hidden", display: "flex", flexDirection: "column", minWidth: 0, mb: 3.5, ...sx }}>
      <Box className="shell-panel-head" sx={{ display: "flex", alignItems: "center", gap: 1.5, px: 2.25, py: 1.5,
        background: `linear-gradient(100deg, ${PANEL_UI.headFrom}, ${PANEL_UI.headTo})` }}>
        {Icon && (
          <Box sx={{ width: 34, height: 34, borderRadius: "10px", bgcolor: PANEL_UI.c, color: "#fff", display: "grid",
            placeItems: "center", flexShrink: 0, "& svg": { fontSize: 19 } }}>
            <Icon />
          </Box>
        )}
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography component="h2" noWrap sx={{ fontSize: 16, fontWeight: 650, letterSpacing: "-.005em", color: PANEL_UI.title }}>
            {title}
          </Typography>
          {subtitle && <Typography noWrap sx={{ fontSize: 12.5, color: PANEL_UI.sub }}>{subtitle}</Typography>}
        </Box>
        {count !== undefined && count !== null && (
          <Box sx={{ display: "flex", alignItems: "baseline", gap: 0.75, whiteSpace: "nowrap" }}>
            <Typography component="span" sx={{ fontSize: 22, fontWeight: 650, color: PANEL_UI.title, fontVariantNumeric: "tabular-nums" }}>
              {count}
              {countOf !== undefined && (
                <Box component="span" sx={{ fontSize: 14, fontWeight: 500, color: PANEL_UI.sub }}>/{countOf}</Box>
              )}
            </Typography>
            {countLabel && <Typography component="span" sx={{ fontSize: 12.5, color: PANEL_UI.sub, display: { xs: "none", sm: "inline" } }}>{countLabel}</Typography>}
          </Box>
        )}
        {action}
      </Box>
      <Box sx={{ flex: 1, minWidth: 0, ...(flush ? {} : { px: 2.25, pt: 2, pb: 2.25 }) }}>{children}</Box>
    </Box>
  );
}

// Register-style table. columns: [{ key, label, align, width, render(row) }]
export function DataTable({ columns, rows, rowKey = (r, i) => r.id ?? i, empty = "Nothing to show." }) {
  if (!rows.length) {
    return <Typography sx={{ px: 2.25, py: 2.5, fontSize: 14, color: PANEL_UI.muted }}>{empty}</Typography>;
  }
  const cell = { px: 1.5, borderBottom: `1px solid ${PANEL_UI.line}`, textAlign: "left" };
  return (
    <Box sx={{ overflowX: "auto" }}>
      <Box component="table" sx={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5, color: PANEL_UI.ink,
        "& tbody tr": { transition: "background .12s" }, "& tbody tr:hover": { bgcolor: "#f1f3f7" },
        "& tbody tr:last-of-type td": { borderBottom: 0 } }}>
        <thead>
          <tr>
            {columns.map((c) => (
              <Box component="th" key={c.key} sx={{ ...cell, py: 1.25, bgcolor: PANEL_UI.th, color: PANEL_UI.thInk, fontWeight: 600,
                fontSize: 11.5, letterSpacing: ".04em", textTransform: "uppercase", whiteSpace: "nowrap",
                textAlign: c.align || "left", width: c.width, "&:first-of-type": { pl: 2.25 }, "&:last-of-type": { pr: 2.25 } }}>
                {c.label}
              </Box>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={rowKey(r, i)}>
              {columns.map((c) => (
                <Box component="td" key={c.key} sx={{ ...cell, py: 1.4, verticalAlign: "middle", textAlign: c.align || "left",
                  "&:first-of-type": { pl: 2.25 }, "&:last-of-type": { pr: 2.25 } }}>
                  {c.render ? c.render(r) : r[c.key]}
                </Box>
              ))}
            </tr>
          ))}
        </tbody>
      </Box>
    </Box>
  );
}

// Soft status pill used in register tables ("✓ On plan").
const PILL_TONES = {
  navy: { bg: "#e6ebf6", ink: "#22397a" },
  bad: { bg: "#fde9e6", ink: "#b3261e" },
  warn: { bg: "#fdf2dd", ink: "#8a5300" },
  neutral: { bg: "#edeff3", ink: "#535b6c" },
};
export function Pill({ children, tone = "navy", icon }) {
  const t = PILL_TONES[tone] || PILL_TONES.neutral;
  return (
    <Box component="span" sx={{ display: "inline-flex", alignItems: "center", gap: 0.5, px: 1.1, py: 0.3, borderRadius: 999,
      bgcolor: t.bg, color: t.ink, fontSize: 12.5, fontWeight: 600, whiteSpace: "nowrap", "& svg": { fontSize: 14 } }}>
      {icon}{children}
    </Box>
  );
}
