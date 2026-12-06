// client/src/shell/ModuleNav.jsx
// The active module's menu (sections from shell/navigation.js), drawn as a
// horizontal row under the module tabs. Replaces the old left sidebars.
// Scrolls sideways when it does not fit.
import React from "react";
import { Link as RouterLink, useLocation } from "react-router-dom";
import { Box, Typography } from "@mui/material";
import { findNavItem } from "./navigation";
import { SHELL_SUBNAV_H } from "./layoutMode";

export default function ModuleNav({ module }) {
  const { pathname } = useLocation();
  if (!module?.sections) return null;
  const active = findNavItem(module, pathname);

  return (
    <Box
      component="nav"
      aria-label={`${module.label} menu`}
      className="shell-modulenav"
      sx={{
        height: SHELL_SUBNAV_H, display: "flex", alignItems: "stretch", gap: 0.25, px: { xs: 1, md: 2 },
        bgcolor: "#fafcfd", borderBottom: "1px solid #d9e2e9", overflowX: "auto", scrollbarWidth: "thin",
      }}
    >
      {module.sections.map((section, si) => (
        <Box key={section.id} sx={{ display: "flex", alignItems: "stretch", flexShrink: 0 }}>
          {si > 0 && <Box sx={{ width: "1px", bgcolor: "#d9e2e9", my: 1.25, mx: 1.25 }} />}
          {section.title && (
            <Typography sx={{ alignSelf: "center", px: 1, fontSize: 10.5, fontWeight: 600, letterSpacing: "0.08em",
              color: "text.secondary", whiteSpace: "nowrap" }}>
              {section.title.toUpperCase()}
            </Typography>
          )}
          {(section.ListItems || []).map((item) => {
            const isActive = active === item;
            return (
              <Box
                key={item.id}
                component={RouterLink}
                to={item.url}
                aria-current={isActive ? "page" : undefined}
                sx={{
                  display: "flex", alignItems: "center", gap: 0.75, px: 1.25, fontSize: 13, whiteSpace: "nowrap",
                  textDecoration: "none",
                  color: isActive ? "primary.main" : "text.primary",
                  fontWeight: isActive ? 600 : 400,
                  boxShadow: isActive ? "inset 0 -2px 0 #0879df" : "none",
                  "&:hover": { color: "primary.main", bgcolor: "#f0f5fa" },
                  "& svg": { fontSize: 15, flexShrink: 0, color: isActive ? "primary.main" : "text.secondary" },
                }}
              >
                {item.icon}
                <span>{item.title}</span>
              </Box>
            );
          })}
        </Box>
      ))}
    </Box>
  );
}
