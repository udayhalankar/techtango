// client/src/shell/AppWindow.jsx
// A custom application in its own browser tab: the application and one slim bar with
// its name, the tenant and the signed-in user. No logo, menu or breadcrumb, in both
// layouts. A page puts its name and buttons into the bar with <AppWindowBar>.
import React, { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Outlet, useNavigate } from "react-router-dom";
import { Avatar, Box, Button, Divider, Typography } from "@mui/material";
import { ThemeProvider } from "@mui/material/styles";
import LogoutIcon from "@mui/icons-material/Logout";
import { useLayoutMode } from "./layoutMode";
import { navyTheme, sameTheme } from "./navyTheme";
import { useShellSkin } from "./skin";
import { useShellSession } from "./useShellData";
import { SHELL_UI } from "./ui";

const BAR_H = 48;
const AppWindowContext = createContext(null);

/** Pages that run a custom application. */
export const isAppWindowPath = (pathname) => /^\/(customapps|aicrudapp|aidashboardapp)\/[^/]+\/?$/.test(String(pathname || ""));

/** null when the page is not in an application window. */
export const useAppWindow = () => useContext(AppWindowContext);

/** title: name of the application. onLeave: async, returns false to stop the sign-out. */
export function AppWindowBar({ title, onLeave, children }) {
  const win = useAppWindow();
  const leave = win?.leave;
  useEffect(() => {
    if (!leave) return undefined;
    leave.current = onLeave || null;
    return () => { leave.current = null; };
  }, [leave, onLeave]);
  useEffect(() => {
    if (!title) return undefined;
    const before = document.title;
    document.title = title;
    return () => { document.title = before; };
  }, [title]);
  if (!win?.slot) return null;
  return createPortal(
    <>
      <Typography component="h1" noWrap sx={{ fontSize: 15, fontWeight: 600, color: SHELL_UI.text, minWidth: 0 }}>{title}</Typography>
      <Box sx={{ flex: 1 }} />
      {children}
    </>, win.slot);
}

export default function AppWindow() {
  const { isShell } = useLayoutMode();
  const { skin } = useShellSkin();
  const session = useShellSession();
  const navigate = useNavigate();
  const [slot, setSlot] = useState(null);
  const leave = useRef(null);
  const value = useMemo(() => ({ slot, leave }), [slot]);

  useLayoutEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--app-top-offset", `${BAR_H}px`);
    root.style.setProperty("--app-side-offset", "0px");
    if (isShell) root.setAttribute("data-shell-skin", skin);
    return () => {
      root.style.removeProperty("--app-top-offset");
      root.style.removeProperty("--app-side-offset");
      root.removeAttribute("data-shell-skin");
    };
  }, [isShell, skin]);

  const signOut = async () => {
    if (leave.current && (await leave.current()) === false) return;
    navigate("/logout");
  };
  const tenant = session.tenantName || (session.tenantId ? `Tenant ${session.tenantId}` : "");
  const initials = session.name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join("");

  return (
    <ThemeProvider theme={isShell && skin === "navy" ? navyTheme : sameTheme}>
      <AppWindowContext.Provider value={value}>
        <Box component="header" sx={{ position: "fixed", top: 0, left: 0, right: 0, zIndex: (t) => t.zIndex.appBar, height: BAR_H, boxSizing: "border-box",
          display: "flex", alignItems: "center", gap: 1.5, px: 2, bgcolor: "#fff", borderBottom: `1px solid ${SHELL_UI.border}` }}>
          <Box ref={setSlot} sx={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 1.5 }} />
          <Divider orientation="vertical" flexItem sx={{ my: 1.25, display: { xs: "none", sm: "block" } }} />
          {tenant && (
            <Typography noWrap title="Your tenant" sx={{ fontSize: 13, fontWeight: 600, color: SHELL_UI.text, maxWidth: 200, flexShrink: 0, display: { xs: "none", sm: "block" } }}>
              <Box component="span" sx={{ color: SHELL_UI.muted, fontWeight: 400 }}>Tenant: </Box>{tenant}
            </Typography>
          )}
          <Box title={session.email || session.name} sx={{ display: "flex", alignItems: "center", gap: 1, flexShrink: 0 }}>
            <Avatar src={session.picture || undefined} alt={session.name} sx={{ width: 28, height: 28, fontSize: 12, bgcolor: "primary.main" }}>{initials}</Avatar>
            <Typography noWrap sx={{ fontSize: 13, fontWeight: 600, color: SHELL_UI.text, maxWidth: 180, display: { xs: "none", md: "block" } }}>
              {session.name}
              {session.role && <Box component="span" sx={{ color: SHELL_UI.muted, fontWeight: 400 }}> · {session.role.replace(/_/g, " ")}</Box>}
            </Typography>
          </Box>
          <Button size="small" onClick={signOut} startIcon={<LogoutIcon fontSize="small" />} aria-label="Sign out"
            sx={{ color: "text.secondary", textTransform: "none", minWidth: 0, flexShrink: 0, "& .MuiButton-startIcon": { mr: { xs: 0, sm: 0.5 } } }}>
            <Box component="span" sx={{ display: { xs: "none", sm: "inline" } }}>Sign out</Box>
          </Button>
        </Box>
        <Box component="main" className="page-content" sx={{ pt: `${BAR_H}px`, minWidth: 0 }}>
          <Outlet />
        </Box>
      </AppWindowContext.Provider>
    </ThemeProvider>
  );
}
