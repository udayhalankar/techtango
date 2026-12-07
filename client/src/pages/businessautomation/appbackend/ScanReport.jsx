// Result of the security scan, worst first.
import React from "react";
import { Box, Typography } from "@mui/material";
import { SHELL_UI, StatusChip } from "../../../shell/ui";

const LEVEL = { block: { label: "Must be fixed", tone: "bad" }, warn: { label: "Please check", tone: "warn" }, info: { label: "Note", tone: "neutral" } };

export default function ScanReport({ report }) {
  if (!report.findings.length) return <Typography sx={{ fontSize: 14 }}>No problems found.</Typography>;
  return (
    <Box component="ul" sx={{ listStyle: "none", m: 0, p: 0 }}>
      {report.findings.map((f, i) => (
        <Box component="li" key={`${f.code}${f.file}${f.line}${i}`} sx={{ display: "flex", gap: 1.5, py: 1, alignItems: "flex-start", borderTop: i ? `1px solid ${SHELL_UI.divider}` : 0 }}>
          <Box sx={{ width: 108, flexShrink: 0 }}><StatusChip label={LEVEL[f.level].label} tone={LEVEL[f.level].tone} /></Box>
          <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ fontSize: 14, fontWeight: 600 }}>{f.title}</Typography>
            <Typography sx={{ fontSize: 13, color: SHELL_UI.muted, overflowWrap: "anywhere" }}>
              {f.detail}{f.file ? ` (${f.file}${f.line ? `, line ${f.line}` : ""})` : ""}
            </Typography>
          </Box>
        </Box>
      ))}
    </Box>
  );
}
