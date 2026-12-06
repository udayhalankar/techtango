// client/src/pages/home/HomeShellView.jsx
// Home in the AppShell layout (Control Center style). Home.js keeps the data
// and the classic view; this file only lays the same data out differently.
import React from "react";
import { Box, Button, IconButton, Tooltip, Typography } from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import StarRoundedIcon from "@mui/icons-material/StarRounded";
import WebAssetOutlinedIcon from "@mui/icons-material/WebAssetOutlined";
import HistoryOutlinedIcon from "@mui/icons-material/HistoryOutlined";
import { Link } from "react-router-dom";
import {
  AppCard, CardGrid, KeyValueRows, Section, ShellPage, ShellPageHeader, StatStrip, SHELL_UI,
} from "../../shell/ui";

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

function formatDate(v) {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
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

  return (
    <ShellPage>
      <ShellPageHeader
        eyebrow="Digital workplace"
        title={`${greeting()}${name ? `, ${name}` : ""}`}
        description="Here's what needs your attention today."
        actions={
          <Button variant="outlined" onClick={onManage} sx={{ borderRadius: "3px", textTransform: "none", fontWeight: 600 }}>
            Manage applications
          </Button>
        }
      />

      <StatStrip
        items={workItems.map((w) => ({
          label: w.title,
          value: w.value,
          caption: w.subtitle,
          to: w.to,
          color: w.title === "Overdue" && w.value > 0 ? "#a52a1f" : undefined,
        }))}
      />

      <Section
        plain
        title="Applications"
        subtitle="Business applications your tenant subscribes to"
        action={
          <Button startIcon={<AddIcon />} onClick={onManage} sx={{ textTransform: "none", fontWeight: 600 }}>
            Add application
          </Button>
        }
      >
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
                  meta={[
                    { label: "Subscribed since", value: formatDate(m.start_date) },
                    { label: "Ends", value: formatDate(m.end_date) || "No end date" },
                  ]}
                  note={`Module ${m.module_id}`}
                  actionLabel="Open"
                  to={to && to !== "#" ? to : undefined}
                  onAction={() => onAppClick(m)}
                />
              );
            })}
          </CardGrid>
        )}
      </Section>

      <Section
        plain
        title="Favorites"
        subtitle="Published applications you starred"
        action={
          <Button component={Link} to="/customapps" sx={{ textTransform: "none", fontWeight: 600 }}>
            All applications
          </Button>
        }
      >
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
      </Section>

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
    </ShellPage>
  );
}
