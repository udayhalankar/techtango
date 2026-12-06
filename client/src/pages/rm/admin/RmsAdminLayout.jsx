// src/pages/rm/admin/RmsAdminLayout.jsx
// RMS sidebar pages under /rmsadmin/*, laid out like RmConfigLayout.
import React from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { Box } from "@mui/material";
import LeftMenu from "../../../components/rmsMenu/RmsMenu";

import RmsDashboardPage from "./RmsDashboardPage";
import TenantsPage from "./TenantsPage";
import SubtenantsPage from "./SubtenantsPage";
import RmsRequestsPage from "./RmsRequestsPage";
import RolesPage from "./RolesPage";
import BillingPage from "./BillingPage";
import DataManagementPage from "./DataManagementPage";
import ReportsPage from "./ReportsPage";

const NAVBAR_H = "var(--app-top-offset, 66px)"; // AppShell sets it; classic uses 66px
const SIDENAV_W = "var(--app-side-offset, 232px)";

export default function RmsAdminLayout() {
  return (
    <Box sx={{ display: "flex" }}>
      <LeftMenu width={SIDENAV_W} offsetTop={NAVBAR_H} />
      <Box sx={{ position: "fixed", top: NAVBAR_H, left: SIDENAV_W, right: 0, bottom: 0, overflowY: "auto", p: 2 }}>
        <Routes>
          <Route index element={<Navigate to="dashboard" replace />} />
          <Route path="dashboard" element={<RmsDashboardPage />} />
          <Route path="tenants" element={<TenantsPage />} />
          <Route path="subtenants" element={<SubtenantsPage />} />
          <Route path="requests" element={<RmsRequestsPage />} />
          <Route path="roles" element={<RolesPage />} />
          <Route path="billing" element={<BillingPage />} />
          <Route path="data" element={<DataManagementPage />} />
          <Route path="reports" element={<ReportsPage />} />
          <Route path="*" element={<Navigate to="dashboard" replace />} />
        </Routes>
      </Box>
    </Box>
  );
}
