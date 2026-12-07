import React from "react";
import DescriptionIcon from "@mui/icons-material/Description";
import DynamicFormIcon from "@mui/icons-material/DynamicForm";
import TableChartIcon from "@mui/icons-material/TableChart";
import StorageIcon from "@mui/icons-material/Storage";
import CoPresent from "@mui/icons-material/CoPresent";
import AccountTree from "@mui/icons-material/AccountTree";
import Ballot from "@mui/icons-material/Ballot";
import BackupTable from "@mui/icons-material/BackupTable";
import AutoFixHigh from "@mui/icons-material/AutoFixHigh";
import DashboardCustomize from "@mui/icons-material/DashboardCustomize"
import AutoGraphIcon from "@mui/icons-material/AutoGraph";
import UploadFileIcon from "@mui/icons-material/UploadFile";
import ManageHistoryIcon from "@mui/icons-material/ManageHistory";
import PrecisionManufacturingIcon from "@mui/icons-material/PrecisionManufacturing";
import DesignServicesIcon from "@mui/icons-material/DesignServices";
import IntegrationInstructionsIcon from "@mui/icons-material/IntegrationInstructions";
import LibraryBooksIcon from "@mui/icons-material/LibraryBooks";
import AccountTreeIcon from "@mui/icons-material/AccountTree";
import WebAssetOutlinedIcon from "@mui/icons-material/WebAssetOutlined";
import DnsOutlinedIcon from "@mui/icons-material/DnsOutlined";
import ModuleTileGrid from "../../components/ModuleTileGrid";

const tiles = [
   {
    label: "AI Simple Application Builder",
    desc: "Describe your app and let AI build the frontend through a short guided conversation",
    to: "/aiappbuilder/simple",
    Icon: AutoFixHigh,
    iconColor: "#2563eb",
  },
  // {
  //   label: "AI Advanced Application Builder",
  //   desc: "Build applications with direct control over fields, validation, dependencies and schema",
  //   to: "/aiappbuilder",
  //   Icon: DesignServicesIcon,
  //   iconColor: "#7c3aed",
  // },
  {
    label: "App Backend Builder",
    desc: "Upload your HTML app. We add the database, APIs and sign-in",
    to: "/appbackendbuilder",
    Icon: DnsOutlinedIcon,
    iconColor: "#0f766e",
  },
  {
    label: "Enterprise Experience Builder",
    desc: "Create Pages",
    to: "/enterpriseexperiencebuilder",
    Icon: CoPresent,
    iconColor: "#922b8d",
  },
   {
    label: "Workflow Studio",
    desc: "Streamline Business Form Workflows, Design and Deploy Workflows with a level of ease never experienced before",
    to: "/simplewfb",
    Icon: AccountTree,
    iconColor: "#be185d",
  },
  {
    label: "Data Application Builder",
    desc: "Build full data-driven applications without coding",
    to: "/crudwebpage",
    Icon: BackupTable,
    iconColor: "#ea580c",
  },
  // {
  //   label: "Experience Builder",
  //   desc: "Create Pages",
  //   to: "/experiencebuilder",
  //   Icon: Ballot,
  //   iconColor: "#0f766e",
  // },
  {
    label: "Entity Data Model Builder",
    desc: "Build reusable schemas and keep your data structures consistent",
    to: "/datatablebuilder",
    Icon: StorageIcon,
    iconColor: "#7c3aed",
  },
  
 
 
  // {
  //   label: "Dashboard Studio",
  //   desc: "Create Dashboards to Vusualize Enterprise Processes",
  //   to: "/dashboardbuilder",
  //   Icon: DashboardCustomize,
  //   iconColor: "#0891b2",
  // },
  {
    label: "Bulk Uploader",
    desc: "Import CSV/Excel",
    to: "/bulkuploader",
    Icon: UploadFileIcon,
    iconColor: "#b45309",
  },
];

export default function BusinessAutomation() {
  return (
    // <ModuleTileGrid
    //   title="Business Automation"
    //   subtitle="Streamline business form creation, workflow automation, and gain insights through reports, charts, and dashboards."
    //   titleBarColor="#1f355d"
    //   searchEnabled
    //   searchPlaceholder="Search business automation"
    //   tiles={tiles}
    //   tilesPerRow={{ xs: 1, sm: 2, md: 4, lg: 4 }}
    //   maxRows={2}
    //   containerMaxWidth="lg"
    // />
<ModuleTileGrid
  plainToolbar
  title="Business Automation"

  subtitle="Streamline business form creation, workflow automation, and gain insights through reports, charts, and dashboards."

  searchPlaceholder="Search business automation"

  tiles={tiles}
/>

  );
}
