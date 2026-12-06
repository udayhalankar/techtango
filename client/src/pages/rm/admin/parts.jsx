// src/pages/rm/admin/parts.jsx
// Shared pieces for the RMS admin pages: data loading, page header, stat tiles,
// single-series bar lists, and admin gating.
import React from "react";
import { Alert, Box, Card, CardContent, CircularProgress, Typography } from "@mui/material";
import api from "../../../services/api";

// Chart roles (validated reference palette, light surface).
export const VIZ = {
  series1: "#257de0", // blue
  series2: "#f47230", // orange
  track: "#eef2f7",
  textPrimary: "#191919",
  textSecondary: "#666666",
};

// GET /api/rmsadmin/<path>; returns { data, error, loading, reload }.
export function useRmsAdmin(path) {
  const [state, setState] = React.useState({ data: null, error: "", loading: true });
  const load = React.useCallback(async () => {
    setState((s) => ({ ...s, loading: true, error: "" }));
    try {
      const { data } = await api.get(`/rmsadmin/${path}`);
      setState({ data, error: "", loading: false });
    } catch (e) {
      const msg = e?.response?.data?.error || e?.response?.data?.message || e.message || "Failed to load";
      setState({ data: null, error: msg, loading: false });
    }
  }, [path]);
  React.useEffect(() => { load(); }, [load]);
  return { ...state, reload: load };
}

export function PageHeader({ title, subtitle, actions }) {
  return (
    <Box sx={{ display: "flex", alignItems: "flex-end", gap: 2, mb: 2 }}>
      <Box sx={{ flex: 1 }}>
        <Typography variant="h6" sx={{ color: "#f0772c", fontWeight: 700 }}>{title}</Typography>
        {subtitle && <Typography variant="body2" sx={{ color: VIZ.textSecondary }}>{subtitle}</Typography>}
      </Box>
      {actions}
    </Box>
  );
}

export function LoadState({ loading, error, children }) {
  if (loading) return <Box sx={{ p: 4, textAlign: "center" }}><CircularProgress size={28} /></Box>;
  if (error) return <Alert severity="error">{error}</Alert>;
  return children;
}

export function StatTile({ label, value, hint }) {
  return (
    <Card variant="outlined" sx={{ flex: "1 1 160px", minWidth: 160 }}>
      <CardContent>
        <Typography variant="body2" sx={{ color: VIZ.textSecondary }}>{label}</Typography>
        <Typography sx={{ fontSize: 30, fontWeight: 700, color: VIZ.textPrimary, lineHeight: 1.2 }}>
          {value ?? "—"}
        </Typography>
        {hint && <Typography variant="caption" sx={{ color: VIZ.textSecondary }}>{hint}</Typography>}
      </CardContent>
    </Card>
  );
}

export function SectionCard({ title, children }) {
  return (
    <Card variant="outlined" sx={{ flex: "1 1 320px", minWidth: 300 }}>
      <CardContent>
        <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 1.5 }}>{title}</Typography>
        {children}
      </CardContent>
    </Card>
  );
}

const pretty = (s) => String(s ?? "").replace(/_/g, " ");

// One series of counts as horizontal bars. Labels and values sit in text ink;
// the bar carries magnitude only. Hover shows the exact value and share.
export function BarList({ rows, labelKey = "label", valueKey = "n", empty = "No data yet" }) {
  const list = Array.isArray(rows) ? rows : [];
  if (!list.length) return <Typography variant="body2" sx={{ color: VIZ.textSecondary }}>{empty}</Typography>;
  const max = Math.max(...list.map((r) => Number(r[valueKey]) || 0), 1);
  const total = list.reduce((a, r) => a + (Number(r[valueKey]) || 0), 0);
  return (
    <Box component="ul" sx={{ listStyle: "none", m: 0, p: 0, display: "grid", gap: 1 }}>
      {list.map((r) => {
        const v = Number(r[valueKey]) || 0;
        const share = total ? Math.round((v / total) * 100) : 0;
        return (
          <Box component="li" key={r[labelKey]} title={`${pretty(r[labelKey])}: ${v} (${share}%)`}
               sx={{ display: "grid", gridTemplateColumns: "minmax(110px, 40%) 1fr 44px", alignItems: "center", gap: 1 }}>
            <Typography variant="body2" noWrap sx={{ color: VIZ.textPrimary }}>{pretty(r[labelKey])}</Typography>
            <Box sx={{ height: 10, background: VIZ.track, borderRadius: "4px" }}>
              <Box sx={{ width: `${(v / max) * 100}%`, minWidth: v ? 4 : 0, height: "100%", background: VIZ.series1, borderRadius: "4px" }} />
            </Box>
            <Typography variant="body2" sx={{ textAlign: "right", color: VIZ.textPrimary, fontVariantNumeric: "tabular-nums" }}>{v}</Typography>
          </Box>
        );
      })}
    </Box>
  );
}

// Renders children only for admins; others get a clear message instead of an empty table.
export function AdminOnly({ children }) {
  const { data, loading, error } = useRmsAdmin("me");
  return (
    <LoadState loading={loading} error={error}>
      {data?.isAdmin ? children : (
        <Alert severity="info">This page is available to administrators only.</Alert>
      )}
    </LoadState>
  );
}

export const fmtDate = (v) => (v ? new Date(v).toLocaleDateString() : "");
export const fmtMoney = (v) =>
  Number(v || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export { pretty };
