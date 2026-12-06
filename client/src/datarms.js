// src/datarms.js
// RMS sidebar (rendered by components/rmsMenu/RmsMenu). Every url must match a
// route in config/modulesConfig.js or the nested routes in
// pages/rm/admin/RmsAdminLayout.jsx.
import React from "react";
import { AiFillHome } from "react-icons/ai";
import { MdAdminPanelSettings, MdAssignmentTurnedIn, MdOutlineDashboardCustomize } from "react-icons/md";
import { FaUsersCog, FaUserShield } from "react-icons/fa";
import { FaClipboardList } from "react-icons/fa6";
import { LiaFileInvoiceDollarSolid } from "react-icons/lia";
import { RiDatabaseLine } from "react-icons/ri";
import { TbReportSearch } from "react-icons/tb";

export const menurms = [
  {
    id: 1,
    ListItems: [
      { id: 1, title: "RMS Home", url: "/rms", icon: <AiFillHome /> },
      { id: 2, title: "Dashboard", url: "/rmsadmin/dashboard", icon: <MdOutlineDashboardCustomize /> },
      { id: 3, title: "My Assignments", url: "/rcassignments", icon: <MdAssignmentTurnedIn /> },
    ],
  },
  {
    id: 2,
    title: "General",
    ListItems: [
      { id: 1, title: "Administration", url: "/adminpanel", icon: <MdAdminPanelSettings /> },
      { id: 2, title: "Tenants", url: "/rmsadmin/tenants", icon: <FaUsersCog /> },
      { id: 3, title: "Subtenants", url: "/rmsadmin/subtenants", icon: <FaUsersCog /> },
      { id: 4, title: "RMS Requests", url: "/rmsadmin/requests", icon: <FaClipboardList /> },
      { id: 5, title: "Roles Mgmt", url: "/rmsadmin/roles", icon: <FaUserShield /> },
      { id: 6, title: "Billing", url: "/rmsadmin/billing", icon: <LiaFileInvoiceDollarSolid /> },
      { id: 7, title: "Data Management", url: "/rmsadmin/data", icon: <RiDatabaseLine /> },
      { id: 8, title: "Reports", url: "/rmsadmin/reports", icon: <TbReportSearch /> },
    ],
  },
];
