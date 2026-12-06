// client/src/shell/AppShell.jsx
// The signed-in chrome for the "shell" layout (see shell/layoutMode.js):
//   BrandBar (64px)  logo · tenant · environment · page actions · settings · user · sign out
//   PrimaryNav (48px) module tabs the tenant subscribes to
//   ContextStrip (34px) breadcrumb · API / database health
//   ModuleNav (44px, optional) the active module's menu, as a row
//   Workspace the routed page
// Pages render only their own content. Pages that pin panels with
// position: fixed read --app-top-offset / --app-side-offset (set here).
import React, { useLayoutEffect, useState } from "react";
import { Link as RouterLink, Outlet, useLocation } from "react-router-dom";
import {
  Avatar, Box, Button, Divider, IconButton, ListItemIcon, ListItemText, ListSubheader, Menu, MenuItem,
  Tooltip, Typography,
} from "@mui/material";
import { ThemeProvider, useTheme } from "@mui/material/styles";
import SettingsOutlinedIcon from "@mui/icons-material/SettingsOutlined";
import LogoutIcon from "@mui/icons-material/Logout";
import CheckIcon from "@mui/icons-material/Check";
import AdminPanelSettingsOutlinedIcon from "@mui/icons-material/AdminPanelSettingsOutlined";
import StorageOutlinedIcon from "@mui/icons-material/StorageOutlined";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import logo from "../components/navbar/ttlogo.png";
import { MODULES, findModule, isModuleVisible, pageTitle } from "./navigation";
import { SHELL_BRAND_H, SHELL_NAV_H, SHELL_STRIP_H, SHELL_SUBNAV_H, SHELL_TOP } from "./layoutMode";
import { useHealth, useShellSession } from "./useShellData";
import { useLayoutSwitchItems } from "./LayoutSwitchMenu";
import ModuleNav from "./ModuleNav";
import ExperienceActions from "./ExperienceActions";
import { useShellSkin } from "./skin";
import { useHiddenMenuItems } from "./menuSettings";
import { navyTheme, sameTheme } from "./navyTheme";
import "./vibrant.css";
import "./navy.css";

const BORDER = "#d9e2e9";
// Bootstrap's global "a:hover { text-decoration: underline }" must not reach the chrome.
const NO_UNDERLINE = { "& a, & a:hover, & a:focus": { textDecoration: "none" } };

function initials(name) {
  return String(name || "?")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join("") || "?";
}

function envLabel(env) {
  if (!env || env === "production") return null;
  return env.charAt(0).toUpperCase() + env.slice(1);
}

function SettingsMenu({ isAdmin }) {
  const [anchor, setAnchor] = useState(null);
  const close = () => setAnchor(null);
  const layoutItems = useLayoutSwitchItems(close);
  const { skin, setSkin } = useShellSkin();
  const skinItems = [
    <Divider key="skin-d" />,
    <ListSubheader key="skin-h" sx={{ lineHeight: "32px", fontSize: 11, fontWeight: 600, letterSpacing: "0.08em" }}>THEME</ListSubheader>,
    ...[
      { key: "vibrant", label: "Vibrant", hint: "Soft gradients and coloured icons (default)" },
      { key: "navy", label: "Navy", hint: "Quiet navy panels, plain cards, wider margins" },
      { key: "standard", label: "Standard", hint: "Flat console look" },
    ].map((o) => (
      <MenuItem key={`skin-${o.key}`} selected={skin === o.key} onClick={() => { close(); setSkin(o.key); }}>
        <ListItemIcon sx={{ minWidth: 28 }}>{skin === o.key ? <CheckIcon fontSize="small" /> : null}</ListItemIcon>
        <ListItemText primary={o.label} secondary={o.hint} primaryTypographyProps={{ fontSize: 13 }} secondaryTypographyProps={{ fontSize: 11 }} />
      </MenuItem>
    )),
  ];
  return (
    <>
      <Tooltip title="Settings">
        <IconButton aria-label="Settings" onClick={(e) => setAnchor(e.currentTarget)} size="small">
          <SettingsOutlinedIcon fontSize="small" />
        </IconButton>
      </Tooltip>
      <Menu
        anchorEl={anchor}
        open={Boolean(anchor)}
        onClose={close}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
        slotProps={{ paper: { sx: { minWidth: 260, mt: 0.5, border: `1px solid ${BORDER}` }, elevation: 2 } }}
      >
        {layoutItems}
        {skinItems}
        {isAdmin && <Divider key="d" />}
        {isAdmin && (
          <MenuItem key="admin" component={RouterLink} to="/adminpanel" onClick={close}>
            <ListItemIcon sx={{ minWidth: 28 }}><AdminPanelSettingsOutlinedIcon fontSize="small" /></ListItemIcon>
            <ListItemText primary="Admin panel" primaryTypographyProps={{ fontSize: 13 }} />
          </MenuItem>
        )}
        {isAdmin && (
          <MenuItem key="db" component={RouterLink} to="/dbsettings" onClick={close}>
            <ListItemIcon sx={{ minWidth: 28 }}><StorageOutlinedIcon fontSize="small" /></ListItemIcon>
            <ListItemText primary="Database settings" primaryTypographyProps={{ fontSize: 13 }} />
          </MenuItem>
        )}
      </Menu>
    </>
  );
}

function StatusDot({ label, state }) {
  const color = state === "ok" ? "#1f8a4c" : state === "down" ? "#c62828" : "#9fb3c4";
  const text = state === "ok" ? "up" : state === "down" ? "down" : "checking";
  return (
    <Box component="span" sx={{ display: "inline-flex", alignItems: "center", gap: 0.75 }} title={`${label}: ${text}`}>
      <Box component="span" sx={{ width: 7, height: 7, borderRadius: "50%", bgcolor: color }} />
      <span>{label}</span>
      <Box component="span" sx={{ color: state === "down" ? "#c62828" : "text.secondary" }}>{text}</Box>
    </Box>
  );
}

export default function AppShell() {
  const theme = useTheme();
  const { pathname } = useLocation();
  const session = useShellSession();
  const health = useHealth();
  const { skin } = useShellSkin();
  const hiddenMenuItems = useHiddenMenuItems();

  const module = findModule(pathname);
  const showModuleNav = Boolean(module?.sections);
  const topOffset = SHELL_TOP + (showModuleNav ? SHELL_SUBNAV_H : 0);
  const title = pageTitle(module, pathname);
  // Tabs the tenant subscribes to, minus those hidden in Display settings.
  const tabs = MODULES.filter((m) => isModuleVisible(m, session) && !hiddenMenuItems.includes(m.key));
  const env = envLabel(health.env);

  // Expose the chrome size to pages that use position: fixed. Removed again
  // when the shell unmounts, so the classic layout keeps its own numbers.
  useLayoutEffect(() => {
    const root = document.documentElement.style;
    root.setProperty("--app-top-offset", `${topOffset}px`);
    root.setProperty("--app-side-offset", "0px"); // no side menu in the shell
    return () => {
      root.removeProperty("--app-top-offset");
      root.removeProperty("--app-side-offset");
    };
  }, [topOffset]);

  // The skin applies only while the shell is mounted (dialogs are portals, so
  // the attribute sits on <html>). Classic pages never see it.
  useLayoutEffect(() => {
    const el = document.documentElement;
    el.setAttribute("data-shell-skin", skin);
    return () => el.removeAttribute("data-shell-skin");
  }, [skin]);

  return (
    <ThemeProvider theme={skin === "navy" ? navyTheme : sameTheme}>
    <Box className="augmis-appshell" sx={{ minHeight: "100vh", bgcolor: "background.default" }}>
      <Box
        component="header"
        sx={{ position: "fixed", top: 0, left: 0, right: 0, zIndex: theme.zIndex.appBar, bgcolor: "#fff", ...NO_UNDERLINE }}
      >
        {/* BrandBar */}
        <Box className="shell-brandbar" sx={{ height: SHELL_BRAND_H, display: "flex", alignItems: "center", gap: 1.5, px: { xs: 1.5, md: 3 },
          borderBottom: `1px solid ${BORDER}` }}>
          {/* Same logo as the classic Navbar (navbar.scss .logo-*), in every theme: the
              image is cropped to hide its built-in tagline, which is drawn as text instead.
              The side margins pull in the image's transparent edges. */}
          <Box component={RouterLink} to="/home" sx={{ display: "flex", flexDirection: "column", alignItems: "center",
            flexShrink: 0, ml: "-6px", mr: "-12px", textDecoration: "none" }}>
            <Box component="span" sx={{ display: "block", height: 38, overflow: "hidden" }}>
              <Box component="img" src={logo} alt="AUGMIS" sx={{ display: "block", height: 56, width: "auto" }} />
            </Box>
            <Box component="span" sx={{ display: "block", color: "#4b5563", fontFamily: '"Inter", "Roboto", "Arial", sans-serif',
              fontSize: 7, fontWeight: 600, letterSpacing: "0.2px", lineHeight: "8px", whiteSpace: "nowrap" }}>
              AI AUGMENTED INFORMATION SYSTEMS
            </Box>
          </Box>

          <Divider orientation="vertical" flexItem sx={{ my: 2, display: { xs: "none", sm: "block" } }} />

          <Box sx={{ display: { xs: "none", sm: "flex" }, flexDirection: "column", lineHeight: 1.2, minWidth: 0 }}
            title="Your tenant. Ask an administrator to change it.">
            <Typography sx={{ fontSize: 10, fontWeight: 600, letterSpacing: "0.08em", color: "text.secondary" }}>TENANT</Typography>
            <Typography noWrap sx={{ fontSize: 13, fontWeight: 600, maxWidth: 220 }}>
              {session.tenantName || (session.tenantId ? `Tenant ${session.tenantId}` : "All tenants")}
            </Typography>
          </Box>

          {env && (
            <Box component="span" sx={{ px: 1, py: 0.25, borderRadius: 1, fontSize: 11, fontWeight: 600,
              bgcolor: "#fff4e5", color: "#8a4b00", border: "1px solid #f3d3a6", whiteSpace: "nowrap" }}>
              {env}
            </Box>
          )}

          <Box sx={{ flex: 1 }} />

          <ExperienceActions />

          <SettingsMenu isAdmin={session.isAdmin} />

          <Box sx={{ display: "flex", alignItems: "center", gap: 1, minWidth: 0 }}>
            <Avatar src={session.picture || undefined} sx={{ width: 32, height: 32, fontSize: 13, bgcolor: "#0879df" }}>
              {initials(session.name)}
            </Avatar>
            <Box sx={{ display: { xs: "none", md: "block" }, lineHeight: 1.2, minWidth: 0 }}>
              <Typography noWrap sx={{ fontSize: 13, fontWeight: 600, maxWidth: 180 }}>{session.name}</Typography>
              {session.role && (
                <Typography noWrap sx={{ fontSize: 11, color: "text.secondary", maxWidth: 180 }}>
                  {session.role.replace(/_/g, " ")}
                </Typography>
              )}
            </Box>
          </Box>

          <Button component={RouterLink} to="/logout" size="small" startIcon={<LogoutIcon fontSize="small" />}
            sx={{ color: "text.secondary", minWidth: 0, "& .MuiButton-startIcon": { mr: { xs: 0, sm: 0.5 } } }}>
            <Box component="span" sx={{ display: { xs: "none", sm: "inline" } }}>Sign out</Box>
          </Button>
        </Box>

        {/* PrimaryNav */}
        <Box component="nav" aria-label="Modules" className="shell-primarynav" sx={{ height: SHELL_NAV_H, display: "flex", alignItems: "stretch", gap: 0.5,
          px: { xs: 1, md: 2 }, borderBottom: `1px solid ${BORDER}`, overflowX: "auto", scrollbarWidth: "none" }}>
          {tabs.map((m) => {
            const active = module?.key === m.key;
            return (
              <Box
                key={m.key}
                component={RouterLink}
                to={m.to}
                aria-current={active ? "page" : undefined}
                sx={{
                  display: "flex", alignItems: "center", px: 1.5, fontSize: 13, whiteSpace: "nowrap",
                  textDecoration: "none", color: active ? "primary.main" : "text.primary", fontWeight: active ? 600 : 500,
                  boxShadow: active ? "inset 0 -3px 0 #0879df" : "none",
                  "&:hover": { color: "primary.main" },
                }}
              >
                {m.label}
              </Box>
            );
          })}
        </Box>

        {/* ModuleNav: the module's own menu as a second row */}
        {showModuleNav && <ModuleNav module={module} />}

        {/* ContextStrip */}
        <Box className="shell-context" sx={{ height: SHELL_STRIP_H, display: "flex", alignItems: "center", gap: 2, px: { xs: 1.5, md: 3 },
          bgcolor: "#edf3f7", borderBottom: `1px solid ${BORDER}`, fontSize: 12, color: "text.secondary" }}>
          <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, minWidth: 0, flex: 1 }} aria-label="Breadcrumb">
            {module ? (
              <Box component={RouterLink} to={module.to} sx={{ color: "inherit", textDecoration: "none", "&:hover": { color: "primary.main" } }}>
                {module.label}
              </Box>
            ) : (
              <span>AUGMIS</span>
            )}
            {title && title !== module?.label && (
              <>
                <ChevronRightIcon sx={{ fontSize: 14 }} />
                <Typography noWrap component="span" sx={{ fontSize: 12, color: "text.primary", fontWeight: 600 }}>{title}</Typography>
              </>
            )}
          </Box>
          <Box sx={{ display: { xs: "none", sm: "flex" }, alignItems: "center", gap: 2 }}>
            <StatusDot label="API" state={health.api} />
            <StatusDot label="Database" state={health.db} />
          </Box>
        </Box>
      </Box>

      {/* Workspace */}
      <Box
        component="main"
        className="page-content"
        sx={{
          pt: `${topOffset}px`,
          minWidth: 0,
          // AUGMIS console look: cards and panels have almost square corners.
          // Scoped to the workspace, so menus and dialogs (portals) keep theirs.
          "& .MuiPaper-rounded, & .MuiCard-root": { borderRadius: "5px" },
          // Bootstrap (loaded globally) underlines every a:hover. Buttons and
          // cards that are links should not; plain text links keep it.
          "& a.MuiButton-root:hover, & a.MuiPaper-root:hover, & a.MuiCard-root:hover, & a.MuiCardActionArea-root:hover, & a.MuiButtonBase-root:hover, & a.shell-card-link:hover":
            { textDecoration: "none" },
        }}
      >
        <Outlet />
      </Box>
    </Box>
    </ThemeProvider>
  );
}
