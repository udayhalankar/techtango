// client/src/shell/navigation.js
// The AppShell's navigation: module tabs, the routes that belong to each
// module, the module's side menu (ModuleNav) and page titles for the
// breadcrumb. Add a page by adding its route in config/modulesConfig.js and,
// if it belongs to a module, its prefix or menu entry here.
import { menurms } from "../datarms";

// A module tab is shown when the tenant subscribes to one of its module ids or
// names (same rule as components/ProtectedModuleRoute), or always when it has
// neither. adminOnly tabs need users.role = admin (from /api/auth/me).
export const MODULES = [
  {
    key: "home",
    label: "Home",
    to: "/home",
    prefixes: ["/home", "/dashboard"],
  },
  {
    key: "assignments",
    label: "Assignments",
    to: "/workflowassignments",
    moduleIds: [8, 14],
    moduleNames: ["Business Automation"],
    prefixes: ["/workflowassignments", "/wfassignments", "/workflowassign", "/directassignments", "/approvals"],
  },
  {
    key: "forms",
    label: "Forms",
    to: "/forms",
    moduleIds: [8],
    moduleNames: ["Business Automation"],
    prefixes: ["/forms", "/form", "/sbforms"],
  },
  {
    key: "ba",
    label: "Business Automation",
    to: "/businessautomation",
    moduleIds: [8],
    moduleNames: ["Business Automation"],
    prefixes: [
      "/businessautomation", "/homelayout", "/datatablebuilder", "/tables",
      "/experiencebuilder", "/experiencebuilderv2", "/enterpriseexperiencebuilder", "/enterpriseexperience", "/aiexperiencebuilder",
      "/aiappbuilder", "/aicrudapp", "/aidashboardapp", "/customapps", "/appbackendbuilder",
      "/workflowmanager", "/wfmod", "/wfdesigner", "/workflow-designer", "/wflibrary",
      "/simplewfb", "/bulkuploader", "/uicreator", "/dashboardbuilder",
      "/sampledashboard1", "/crudwebpage", "/charts", "/baasidenav",
    ],
  },
  {
    key: "rms",
    label: "RMS",
    to: "/rms",
    moduleIds: [6],
    moduleNames: ["RMS"],
    prefixes: [
      "/rms", "/rmsadmin", "/rmconfig", "/submitrequest", "/processrequest",
      "/rcassignments", "/materialrequest", "/materialrequestmodal", "/registernew",
    ],
    sections: menurms,
  },
  {
    key: "admin",
    label: "Administration",
    to: "/adminpanel",
    adminOnly: true,
    prefixes: ["/adminpanel", "/dbsettings", "/db-schema"],
  },
];

// Breadcrumb titles for routes that are not in a module's side menu.
const PAGE_TITLES = {
  "/home": "Home",
  "/dashboard": "Dashboard",
  "/workflowassignments": "My assignments",
  "/wfassignments": "Workflow tasks",
  "/approvals": "Approvals",
  "/forms": "Forms",
  "/sbforms": "Smart forms",
  "/businessautomation": "Overview",
  "/datatablebuilder": "Data tables",
  "/experiencebuilder": "Experience builder",
  "/enterpriseexperiencebuilder": "Enterprise experience",
  "/enterpriseexperience": "Enterprise experience",
  "/experiencebuilderv2": "Experience builder",
  "/aiappbuilder": "AI app builder",
  "/appbackendbuilder": "App backend builder",
  "/workflowmanager": "Workflow manager",
  "/wfdesigner": "Workflow designer",
  "/wflibrary": "Workflow library",
  "/simplewfb": "Simple workflows",
  "/dashboardbuilder": "Dashboards",
  "/crudwebpage": "Page builder",
  "/customapps": "Custom apps",
  "/bulkuploader": "Bulk uploader",
  "/submitrequest": "Search & submit request",
  "/processrequest": "Process requests",
  "/materialrequest": "Material requests",
  "/registernew": "Physical documents",
  "/rmconfig": "Configuration",
  "/adminpanel": "Admin panel",
  "/dbsettings": "Database settings",
  "/db-schema": "Database schema",
  "/enquiry": "Enquiries",
};

const norm = (p) => String(p || "/").toLowerCase().replace(/\/+$/, "") || "/";

// Whole-segment prefix match: "/rms" matches "/rms" and "/rms/x", not "/rmsadmin".
export function matchesPrefix(pathname, prefix) {
  const p = norm(pathname);
  const pre = norm(prefix);
  return p === pre || p.startsWith(pre + "/");
}

export function findModule(pathname) {
  return MODULES.find((m) => m.prefixes.some((pre) => matchesPrefix(pathname, pre))) || null;
}

export function isModuleVisible(module, { subscriptions = [], isAdmin = false } = {}) {
  if (module.adminOnly) return isAdmin;
  if (!module.moduleIds && !module.moduleNames) return true;
  // Subscriptions not loaded yet: show the tab; the route guard decides access.
  if (!Array.isArray(subscriptions) || subscriptions.length === 0) return true;
  return subscriptions.some((s) => {
    const id = Number(s.module_id);
    const name = String(s.module_name || "").toLowerCase();
    const active = !s.status || String(s.status).toLowerCase() === "active";
    return (
      (module.moduleIds || []).includes(id) ||
      (active && (module.moduleNames || []).some((n) => n.toLowerCase() === name))
    );
  });
}

// The side-menu item that best matches the path (longest url wins).
export function findNavItem(module, pathname) {
  if (!module?.sections) return null;
  let best = null;
  for (const section of module.sections) {
    for (const item of section.ListItems || []) {
      if (matchesPrefix(pathname, item.url) && (!best || item.url.length > best.url.length)) best = item;
    }
  }
  return best;
}

export function pageTitle(module, pathname) {
  const item = findNavItem(module, pathname);
  if (item) return item.title;
  const p = norm(pathname);
  const key = Object.keys(PAGE_TITLES)
    .filter((k) => matchesPrefix(p, k))
    .sort((a, b) => b.length - a.length)[0];
  return key ? PAGE_TITLES[key] : null;
}

export function hasModuleNav(pathname) {
  return Boolean(findModule(pathname)?.sections);
}
