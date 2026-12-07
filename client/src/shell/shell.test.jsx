import React from "react";
import { render, screen, act } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { findModule, hasModuleNav, isModuleVisible, matchesPrefix, pageTitle, MODULES } from "./navigation";
import { LAYOUT_STORAGE_KEY, LayoutModeProvider, readLayoutMode, useLayoutMode, writeLayoutMode } from "./layoutMode";

jest.mock("./AppShell", () => {
  const { Outlet } = require("react-router-dom");
  return function MockAppShell() {
    return <div data-testid="appshell"><Outlet /></div>;
  };
});
jest.mock("../components/navbar/Navbar", () => () => <div data-testid="classic-navbar" />);
jest.mock("../components/footer/Footer", () => () => <div data-testid="classic-footer" />);
jest.mock("./useShellData", () => ({ useShellSession: () => ({ name: "Test User", role: "admin", tenantName: "Test Tenant" }) }));
// eslint-disable-next-line import/first
import Layout from "../components/Layout";
// eslint-disable-next-line import/first
import { isAppWindowPath } from "./AppWindow";

describe("navigation", () => {
  test("prefixes match whole path segments, case-insensitively", () => {
    expect(matchesPrefix("/rms", "/rms")).toBe(true);
    expect(matchesPrefix("/Rms/", "/rms")).toBe(true);
    expect(matchesPrefix("/rmsadmin/dashboard", "/rms")).toBe(false);
    expect(matchesPrefix("/experiencebuilderv2", "/experiencebuilder")).toBe(false);
  });

  test("routes map to their module tab", () => {
    expect(findModule("/rmsadmin/tenants").key).toBe("rms");
    expect(findModule("/rcassignments").key).toBe("rms");
    expect(findModule("/wfdesigner/12").key).toBe("ba");
    expect(findModule("/form/5").key).toBe("forms");
    expect(findModule("/workflowassignments").key).toBe("assignments");
    expect(findModule("/nowhere")).toBeNull();
  });

  test("only RMS routes get a module side menu", () => {
    expect(hasModuleNav("/rmsadmin/dashboard")).toBe(true);
    expect(hasModuleNav("/businessautomation")).toBe(false);
  });

  test("breadcrumb titles prefer the side-menu entry", () => {
    expect(pageTitle(findModule("/rmsadmin/billing"), "/rmsadmin/billing")).toBe("Billing");
    expect(pageTitle(findModule("/registernew"), "/registernew")).toBe("Physical documents");
  });

  test("tabs follow subscriptions and admin rights", () => {
    const rms = MODULES.find((m) => m.key === "rms");
    const admin = MODULES.find((m) => m.key === "admin");
    expect(isModuleVisible(rms, { subscriptions: [] })).toBe(true);
    expect(isModuleVisible(rms, { subscriptions: [{ module_id: 8, module_name: "Business Automation", status: "active" }] })).toBe(false);
    expect(isModuleVisible(rms, { subscriptions: [{ module_id: 6 }] })).toBe(true);
    expect(isModuleVisible(admin, { isAdmin: false })).toBe(false);
    expect(isModuleVisible(admin, { isAdmin: true })).toBe(true);
  });
});

describe("layout mode", () => {
  beforeEach(() => localStorage.clear());

  test("defaults to the shell and remembers a choice", () => {
    expect(readLayoutMode()).toBe("shell");
    writeLayoutMode("classic");
    expect(localStorage.getItem(LAYOUT_STORAGE_KEY)).toBe("classic");
    expect(readLayoutMode()).toBe("classic");
    writeLayoutMode("bogus");
    expect(readLayoutMode()).toBe("classic");
  });

  function renderLayout(path = "/rms") {
    return render(
      <LayoutModeProvider>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route element={<Layout />}>
              <Route path="*" element={<div>page body</div>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </LayoutModeProvider>
    );
  }

  test("Layout renders the AppShell or the untouched classic chrome", () => {
    renderLayout();
    expect(screen.getByTestId("appshell")).toBeInTheDocument();
    expect(screen.queryByTestId("classic-navbar")).toBeNull();
    expect(screen.getByText("page body")).toBeInTheDocument();

    act(() => writeLayoutMode("classic"));
    expect(screen.queryByTestId("appshell")).toBeNull();
    expect(screen.getByTestId("classic-navbar")).toBeInTheDocument();
    expect(screen.getByTestId("classic-footer")).toBeInTheDocument();
    expect(screen.getByText("page body")).toBeInTheDocument();
  });

  test("embedded pages get no chrome in either layout", () => {
    renderLayout("/rms?embedded=1");
    expect(screen.queryByTestId("appshell")).toBeNull();
    expect(screen.queryByTestId("classic-navbar")).toBeNull();
    expect(screen.getByText("page body")).toBeInTheDocument();
  });

  test("custom applications show only tenant, user and sign-out, in both layouts", () => {
    ["shell", "classic"].forEach((mode) => {
      localStorage.setItem(LAYOUT_STORAGE_KEY, mode);
      const { unmount } = renderLayout("/customapps/my_app");
      expect(screen.queryByTestId("appshell")).toBeNull();
      expect(screen.queryByTestId("classic-navbar")).toBeNull();
      expect(screen.getByText("Test Tenant")).toBeInTheDocument();
      expect(screen.getByText(/Test User/)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Sign out" })).toBeInTheDocument();
      expect(screen.getByText("page body")).toBeInTheDocument();
      unmount();
    });
    ["/customapps", "/aiappbuilder", "/home"].forEach((p) => expect(isAppWindowPath(p)).toBe(false));
    ["/aicrudapp/9", "/aidashboardapp/25"].forEach((p) => expect(isAppWindowPath(p)).toBe(true));
  });

  test("useLayoutMode works without a provider", () => {
    function Probe() {
      return <span>{useLayoutMode().mode}</span>;
    }
    localStorage.setItem(LAYOUT_STORAGE_KEY, "classic");
    render(<Probe />);
    expect(screen.getByText("classic")).toBeInTheDocument();
  });
});
