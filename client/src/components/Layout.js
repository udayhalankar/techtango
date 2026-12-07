// src/components/Layout.js
import React from "react";
import Navbar from "./navbar/Navbar";
import Footer from "./footer/Footer";
import { Outlet, useLocation } from "react-router-dom";
import AppShell from "../shell/AppShell";
import AppWindow, { isAppWindowPath } from "../shell/AppWindow";
import { useLayoutMode } from "../shell/layoutMode";

// Two chromes for signed-in pages. "classic" is the original Navbar + Footer,
// kept exactly as it was; "shell" is the AppShell (shell/AppShell.jsx). Users
// switch from the settings menu in either one (see shell/layoutMode.js).
export default function Layout() {
  const location = useLocation();
  const { isShell } = useLayoutMode();
  const params = new URLSearchParams(location.search || "");
  const embedded = params.get("embedded") === "1";
  const preview = params.get("preview") === "1";
  const standalonePublishedExperiencePage =
    location.pathname === "/experiencebuilder" && Boolean(params.get("pagepub"));

  if (embedded || preview || standalonePublishedExperiencePage) {
    return <Outlet />;
  }
  // Custom applications have a browser tab of their own, without the chrome.
  if (isAppWindowPath(location.pathname)) {
    return <AppWindow />;
  }
  if (isShell) {
    return <AppShell />;
  }
  return (
    <div className="app-shell" style={{ minHeight: "100vh", display: "flex", flexDirection: "column" }}>
      <Navbar />
      <div className="page-content" style={{ paddingTop: "65px", flex: 1 }}>
        <Outlet />
      </div>
      <Footer />
    </div>
  );
}
