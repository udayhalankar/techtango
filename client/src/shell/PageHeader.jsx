// client/src/shell/PageHeader.jsx
// Standard page heading for the AppShell: eyebrow, title, one-line
// description and actions on the right. Works in the classic layout too.
import React from "react";
import { Box, Typography } from "@mui/material";

export default function PageHeader({ eyebrow, title, description, actions, sx }) {
  return (
    <Box
      sx={{ display: "flex", alignItems: { xs: "flex-start", sm: "flex-end" }, justifyContent: "space-between",
        flexDirection: { xs: "column", sm: "row" }, gap: 2, mb: 3, ...sx }}
    >
      <Box sx={{ minWidth: 0 }}>
        {eyebrow && (
          <Typography sx={{ fontSize: 11, fontWeight: 600, letterSpacing: "0.08em", color: "text.secondary" }}>
            {String(eyebrow).toUpperCase()}
          </Typography>
        )}
        <Typography component="h1" sx={{ fontSize: 24, fontWeight: 600, letterSpacing: "-0.01em", lineHeight: 1.25 }}>
          {title}
        </Typography>
        {description && (
          <Typography sx={{ mt: 0.5, color: "text.secondary", fontSize: 13 }}>{description}</Typography>
        )}
      </Box>
      {actions && <Box sx={{ display: "flex", gap: 1, flexShrink: 0 }}>{actions}</Box>}
    </Box>
  );
}
