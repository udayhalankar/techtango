// client/src/pages/home/HomeShellView.jsx
// Home in the AppShell layout (Control Center style). Home.js keeps the data
// and the classic view; this file only lays the same data out differently.
import React from "react";
import { Box, Button, IconButton, Tooltip, Typography } from "@mui/material";
import StarRoundedIcon from "@mui/icons-material/StarRounded";
import WebAssetOutlinedIcon from "@mui/icons-material/WebAssetOutlined";
import HistoryOutlinedIcon from "@mui/icons-material/HistoryOutlined";
import GridViewRoundedIcon from "@mui/icons-material/GridViewRounded";
import StarOutlineRoundedIcon from "@mui/icons-material/StarOutlineRounded";
import ChecklistRoundedIcon from "@mui/icons-material/ChecklistRounded";
import CheckRoundedIcon from "@mui/icons-material/CheckRounded";
import { Link } from "react-router-dom";
import {
  AppCard, CardGrid, DataTable, KeyValueRows, Panel, PANEL_UI, Pill, Section, ShellPage, ShellPageHeader, StatStrip, SHELL_UI,
} from "../../shell/ui";
import { useShellSkin } from "../../shell/skin";

// Where a recent-activity row opens (ids are built in Home.js).
function activityLink(id = "") {
  if (id.startsWith("approval-inbox")) return "/directassignments";
  if (id.startsWith("approval-outbox")) return "/directassignments?tab=outbox";
  return "/workflowassign";
}

const ROW_BUTTON_SX = {
  textTransform: "none", fontWeight: 600, fontSize: 13, borderRadius: "8px", px: 1.5, py: 0.4, minWidth: 0,
  color: PANEL_UI.ink, borderColor: "#cdd2dc", bgcolor: "#fff", whiteSpace: "nowrap",
  "&:hover": { borderColor: PANEL_UI.c, bgcolor: "#f4f6fb" },
};

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

function statusTone(status) {
  const s = String(status || "").toLowerCase();
  return s === "active" ? "good" : s === "expired" || s === "cancelled" ? "bad" : "warn";
}

export default function HomeShellView({
  firstname, workItems, modules, favoriteApps, homeInsights, moduleRoute, getModuleIcon,
  getPublishedApplicationUrl, removeFavorite, onAppClick, onManage,
}) {
  const name = firstname || localStorage.getItem("firstname") || "";
  // Vibrant and navy draw these blocks as EPD-style panels; standard keeps its sections.
  const panels = useShellSkin().skin !== "standard";
  const manageButton = (
    <Button variant="outlined" onClick={onManage}
      sx={{ borderRadius: "3px", textTransform: "none", fontWeight: 600, bgcolor: "#fff", whiteSpace: "nowrap", flexShrink: 0 }}>
      Manage applications
    </Button>
  );
  const allAppsButton = (
    <Button component={Link} to="/customapps" sx={{ textTransform: "none", fontWeight: 600 }}>
      All applications
    </Button>
  );
  const appsBlock = (children) =>
    panels ? (
      <Panel icon={GridViewRoundedIcon} title="Applications" subtitle="Business applications your tenant subscribes to"
        count={modules.length} countLabel="subscribed" action={manageButton}>
        {children}
      </Panel>
    ) : (
      <Section plain title="Applications" subtitle="Business applications your tenant subscribes to" action={manageButton}>
        {children}
      </Section>
    );
  const favoritesBlock = (children) =>
    panels ? (
      <Panel icon={StarOutlineRoundedIcon} title="Favorites" subtitle="Published applications you starred"
        count={favoriteApps.length} countLabel="starred" action={allAppsButton}>
        {children}
      </Panel>
    ) : (
      <Section plain title="Favorites" subtitle="Published applications you starred" action={allAppsButton}>
        {children}
      </Section>
    );

  return (
    <ShellPage>
      <ShellPageHeader
        eyebrow="Digital workplace"
        title={`${greeting()}${name ? `, ${name}` : ""}`}
        description="Here's what needs your attention today."
      />

      <StatStrip
        items={workItems.map((w) => ({
          label: w.title,
          value: w.value,
          caption: w.subtitle,
          to: w.to,
          Icon: w.Icon,
          color: w.title === "Overdue" && w.value > 0 ? "#a52a1f" : undefined,
        }))}
      />

      {appsBlock(
          <>
        {modules.length === 0 ? (
          <Typography sx={{ color: SHELL_UI.muted, fontSize: 14 }}>You have no active subscriptions.</Typography>
        ) : (
          <CardGrid>
            {modules.map((m) => {
              const Icon = getModuleIcon(m.module_name);
              const to = moduleRoute(m);
              return (
                <AppCard
                  key={m.subscription_id}
                  icon={<Icon />}
                  title={m.module_name}
                  status={m.status ? m.status.charAt(0).toUpperCase() + m.status.slice(1) : null}
                  statusTone={statusTone(m.status)}
                  code={String(m.route || "").toLowerCase() || null}
                  description={m.description && m.description !== m.module_name ? m.description : "Open this business application."}
                  statusInFooter
                  actionLabel="Open"
                  to={to && to !== "#" ? to : undefined}
                  onAction={() => onAppClick(m)}
                />
              );
            })}
          </CardGrid>
        )}
          </>
      )}

      {favoritesBlock(
          <>
        {favoriteApps.length === 0 ? (
          <Typography sx={{ color: SHELL_UI.muted, fontSize: 14 }}>
            No favorites yet. Open Custom Applications and select the star on a published application.
          </Typography>
        ) : (
          <CardGrid>
            {favoriteApps.slice(0, 8).map((app) => (
              <AppCard
                key={app.id}
                icon={<WebAssetOutlinedIcon />}
                title={app.app_name || "Published application"}
                code={app.app_slug}
                description={app.requirement || "Open your favorite application."}
                note="Published application"
                to={getPublishedApplicationUrl(app)}
                newTab
                topRight={
                  <Tooltip title="Remove from favorites">
                    <IconButton size="small" aria-label="Remove from favorites" onClick={() => removeFavorite(app.app_slug)}
                      sx={{ color: "#d18b00", mt: -0.5, mr: -1 }}>
                      <StarRoundedIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                }
              />
            ))}
          </CardGrid>
        )}
          </>
      )}

      {panels ? (
        <Box sx={{ display: "grid", gap: 3.5, gridTemplateColumns: { xs: "1fr", lg: "minmax(0, 2fr) minmax(0, 1fr)" } }}>
          <Panel icon={HistoryOutlinedIcon} title="Recent activity" subtitle="Latest items across your assignments"
            count={homeInsights.recentActivity.length} countLabel="items" flush sx={{ mb: 0 }}>
            <DataTable
              empty="No recent activity."
              rows={homeInsights.recentActivity}
              columns={[
                {
                  key: "item", label: "Item",
                  render: (item) => (
                    <Typography sx={{ fontSize: 13.5, fontWeight: 600, color: PANEL_UI.ink, whiteSpace: "nowrap" }}>{item.title}</Typography>
                  ),
                },
                { key: "source", label: "Source", render: (item) => <Box component="span" sx={{ whiteSpace: "nowrap" }}>{String(item.subtitle || "").split(" · ")[0]}</Box> },
                {
                  key: "stage", label: "Stage",
                  render: (item) => <Pill tone="neutral">{String(item.subtitle || "").split(" · ")[1] || "—"}</Pill>,
                },
                { key: "when", label: "When", align: "right", render: (item) => <Box component="span" sx={{ color: PANEL_UI.muted, whiteSpace: "nowrap" }}>{item.timeLabel}</Box> },
                {
                  key: "go", label: "", align: "right", width: 1,
                  render: (item) => (
                    <Button component={Link} to={activityLink(item.id)} variant="outlined" size="small" sx={ROW_BUTTON_SX}>Open</Button>
                  ),
                },
              ]}
            />
          </Panel>

          <Panel icon={ChecklistRoundedIcon} title="My work summary" subtitle="Open items by type"
            count={homeInsights.directInbox + homeInsights.workflowInbox} countLabel="to do" flush sx={{ mb: 0 }}>
            <DataTable
              rows={workItems}
              rowKey={(w) => w.title}
              columns={[
                { key: "title", label: "Work item", render: (w) => <Typography sx={{ fontSize: 13.5, fontWeight: 600, color: PANEL_UI.ink, whiteSpace: "nowrap" }}>{w.title}</Typography> },
                { key: "value", label: "Open", align: "right", render: (w) => <b style={{ fontVariantNumeric: "tabular-nums" }}>{w.value}</b> },
                {
                  key: "status", label: "Status",
                  render: (w) =>
                    w.title === "Overdue" && w.value > 0 ? <Pill tone="bad">Attention</Pill>
                      : w.title === "Outbox" ? <Pill tone="neutral">Sent</Pill>
                      : w.value > 0 ? <Pill tone="navy">Pending</Pill>
                        : <Pill tone="navy" icon={<CheckRoundedIcon />}>Clear</Pill>,
                },
                {
                  key: "go", label: "", align: "right", width: 1,
                  render: (w) => (
                    <Button component={Link} to={w.to || "/workflowassignments"} variant="outlined" size="small" sx={ROW_BUTTON_SX}>{w.action || "View"}</Button>
                  ),
                },
              ]}
            />
          </Panel>
        </Box>
      ) : (
      <Box sx={{ display: "grid", gap: 3.5, gridTemplateColumns: { xs: "1fr", lg: "minmax(0, 2fr) minmax(0, 1fr)" } }}>
          <Section title="Recent activity" subtitle="Latest items across your assignments" sx={{ mb: 0 }} bodySx={{ p: 0 }}>
            {homeInsights.recentActivity.length === 0 ? (
              <Typography sx={{ p: 3, color: SHELL_UI.muted, fontSize: 14 }}>No recent activity.</Typography>
            ) : (
              homeInsights.recentActivity.map((item, i) => {
                const Icon = item.Icon || HistoryOutlinedIcon;
                return (
                  <Box key={item.id} sx={{ display: "flex", alignItems: "center", gap: 1.75, px: 3, py: 1.5,
                    borderTop: i ? `1px solid ${SHELL_UI.divider}` : "none" }}>
                    <Icon sx={{ fontSize: 20, color: "#0879df" }} />
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Typography noWrap sx={{ fontSize: 14, fontWeight: 600 }}>{item.title}</Typography>
                      <Typography noWrap sx={{ fontSize: 12.5, color: SHELL_UI.muted }}>{item.subtitle}</Typography>
                    </Box>
                    <Typography sx={{ fontSize: 12.5, color: SHELL_UI.muted, flexShrink: 0 }}>{item.timeLabel}</Typography>
                  </Box>
                );
              })
            )}
          </Section>
  
          <Section title="My work summary" subtitle="Open items by type" sx={{ mb: 0 }} bodySx={{ py: 1.5 }}>
            <KeyValueRows
              rows={[
                { label: "Assignments", value: homeInsights.directInbox },
                { label: "Workflow tasks", value: homeInsights.workflowInbox },
                { label: "Outbox", value: homeInsights.outbox },
                { label: "Overdue", value: homeInsights.overdue, color: homeInsights.overdue > 0 ? "#a52a1f" : undefined },
              ]}
            />
          </Section>
        </Box>
      )}
    </ShellPage>
  );
}
