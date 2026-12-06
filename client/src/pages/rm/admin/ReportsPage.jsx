// src/pages/rm/admin/ReportsPage.jsx
import React from "react";
import { Box, Table, TableBody, TableCell, TableHead, TableRow, Typography } from "@mui/material";
import { LoadState, PageHeader, SectionCard, StatTile, VIZ, useRmsAdmin } from "./parts";

// Created vs closed per month: two series, each bar labelled with its value.
function MonthlyChart({ rows }) {
  if (!rows.length) return <Typography variant="body2" sx={{ color: VIZ.textSecondary }}>No requests in the last 12 months</Typography>;
  const max = Math.max(...rows.flatMap((r) => [r.created, r.closed]), 1);
  const series = [
    { key: "created", label: "Created", color: VIZ.series1 },
    { key: "closed", label: "Closed", color: VIZ.series2 },
  ];
  return (
    <Box>
      <Box sx={{ display: "flex", gap: 2, mb: 1 }} aria-label="Legend">
        {series.map((s) => (
          <Box key={s.key} sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
            <Box sx={{ width: 10, height: 10, borderRadius: "2px", background: s.color }} />
            <Typography variant="caption" sx={{ color: VIZ.textPrimary }}>{s.label}</Typography>
          </Box>
        ))}
      </Box>
      <Box component="ul" sx={{ listStyle: "none", m: 0, p: 0, display: "grid", gap: 1.25 }}>
        {rows.map((r) => (
          <Box component="li" key={r.month} sx={{ display: "grid", gridTemplateColumns: "72px 1fr", gap: 1, alignItems: "center" }}>
            <Typography variant="body2" sx={{ color: VIZ.textPrimary, fontVariantNumeric: "tabular-nums" }}>{r.month}</Typography>
            <Box sx={{ display: "grid", gap: "2px" }}>
              {series.map((s) => (
                <Box key={s.key} title={`${r.month} ${s.label.toLowerCase()}: ${r[s.key]}`}
                     sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
                  <Box sx={{ width: `${(r[s.key] / max) * 85}%`, minWidth: r[s.key] ? 4 : 0, height: 8, background: s.color, borderRadius: "0 4px 4px 0" }} />
                  <Typography variant="caption" sx={{ color: VIZ.textPrimary, fontVariantNumeric: "tabular-nums" }}>{r[s.key]}</Typography>
                </Box>
              ))}
            </Box>
          </Box>
        ))}
      </Box>
    </Box>
  );
}

function SimpleTable({ columns, rows, empty }) {
  return (
    <Table size="small">
      <TableHead>
        <TableRow>
          {columns.map((c) => (
            <TableCell key={c.key} sx={{ fontWeight: 700 }} align={c.num ? "right" : "left"}>{c.label}</TableCell>
          ))}
        </TableRow>
      </TableHead>
      <TableBody>
        {rows.map((r, i) => (
          <TableRow key={i}>
            {columns.map((c) => (
              <TableCell key={c.key} align={c.num ? "right" : "left"} sx={c.num ? { fontVariantNumeric: "tabular-nums" } : null}>
                {r[c.key] ?? "—"}
              </TableCell>
            ))}
          </TableRow>
        ))}
        {!rows.length && <TableRow><TableCell colSpan={columns.length}>{empty}</TableCell></TableRow>}
      </TableBody>
    </Table>
  );
}

export default function ReportsPage() {
  const { data, loading, error } = useRmsAdmin("reports");
  const otp = data?.otp || {};
  const failRate = otp.attempts ? Math.round((otp.failed / otp.attempts) * 100) : null;

  return (
    <Box>
      <PageHeader title="Reports" subtitle="Volumes, turnaround and workload for the RMS team" />
      <LoadState loading={loading} error={error}>
        {data && (
          <>
            <Box sx={{ display: "flex", gap: 2, flexWrap: "wrap", mb: 2 }}>
              <StatTile label="OTP verifications" value={otp.attempts} />
              <StatTile label="OTP failures" value={otp.failed} hint={failRate !== null ? `${failRate}% of attempts` : undefined} />
            </Box>
            <Box sx={{ display: "flex", gap: 2, flexWrap: "wrap", mb: 2 }}>
              <SectionCard title="Requests per month (last 12 months)">
                <MonthlyChart rows={data.monthly} />
              </SectionCard>
              <SectionCard title="Workload by assignee">
                <SimpleTable
                  columns={[
                    { key: "assignee", label: "Assignee" },
                    { key: "open", label: "Open", num: true },
                    { key: "completed", label: "Completed", num: true },
                    { key: "total", label: "Total", num: true },
                  ]}
                  rows={data.byAssignee}
                  empty="No assignments yet"
                />
              </SectionCard>
            </Box>
            <SectionCard title="Turnaround by request type (closed requests)">
              <SimpleTable
                columns={[
                  { key: "request_type", label: "Request type" },
                  { key: "closed", label: "Closed", num: true },
                  { key: "avg_days", label: "Average days to close", num: true },
                ]}
                rows={data.turnaround}
                empty="No closed requests have a close date recorded yet"
              />
            </SectionCard>
          </>
        )}
      </LoadState>
    </Box>
  );
}
