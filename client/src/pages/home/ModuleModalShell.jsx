// client/src/pages/home/ModuleModalShell.jsx
// "Manage applications" in the AppShell layout (AUGMIS Marketplace style):
// search and filter, subscribed and available modules as catalogue cards,
// a busy state per card, errors shown in the dialog, and a confirm step
// before cancelling a subscription.
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Box, Button, CircularProgress, Dialog, IconButton, Typography } from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import AddIcon from "@mui/icons-material/Add";
import api from "../../services/api";
import { getModuleIconByName } from "./moduleIcons";
import { SearchPanel, SegmentedTabs, StatusChip, SHELL_UI } from "../../shell/ui";
import { accentVars } from "../../shell/skin";

const CONFIRM_MS = 4000;

function ModuleCard({ mod, subscribed, busy, confirming, onSubscribe, onCancel }) {
  const Icon = getModuleIconByName(mod.name);
  return (
    <Box className="shell-card" style={accentVars(mod.name)} sx={{ bgcolor: "#fff", border: `1px solid ${SHELL_UI.border}`, borderRadius: SHELL_UI.radius,
      display: "flex", flexDirection: "column", minWidth: 0 }}>
      <Box sx={{ px: 2.5, pt: 2.25, pb: 2, flex: 1 }}>
        <Box sx={{ display: "flex", alignItems: "flex-start", gap: 1.5 }}>
          <Box className={subscribed ? "shell-card-icon" : undefined} sx={{ width: 36, height: 36, borderRadius: SHELL_UI.radius, display: "grid", placeItems: "center", flexShrink: 0,
            bgcolor: subscribed ? "#eef5fc" : "#f2f5f8", color: subscribed ? "#0879df" : "#60778a" }}>
            <Icon sx={{ fontSize: 20 }} />
          </Box>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography noWrap title={mod.name} sx={{ fontSize: 16, fontWeight: 600, color: SHELL_UI.text, lineHeight: 1.3 }}>
              {mod.name}
            </Typography>
            <Typography noWrap sx={{ mt: 0.25, fontSize: 12, color: SHELL_UI.muted, fontFamily: "ui-monospace, Consolas, monospace" }}>
              {String(mod.routeinfo || "").toLowerCase() || `module ${mod.id}`}
            </Typography>
          </Box>
          <StatusChip label={subscribed ? "Subscribed" : "Available"} tone={subscribed ? "good" : "neutral"} />
        </Box>
        <Typography sx={{ mt: 1.5, fontSize: 13.5, lineHeight: 1.5, color: "#40566b",
          display: "-webkit-box", WebkitBoxOrient: "vertical", WebkitLineClamp: 2, overflow: "hidden" }}>
          {mod.description && mod.description !== mod.name ? mod.description : "No description yet."}
        </Typography>
      </Box>
      <Box sx={{ px: 2.5, py: 1.5, borderTop: `1px solid ${SHELL_UI.border}`, display: "flex", alignItems: "center", gap: 1.5 }}>
        <Typography noWrap sx={{ flex: 1, fontSize: 12.5, color: confirming ? "#a52a1f" : SHELL_UI.muted }}>
          {confirming ? "Your tenant loses access." : `Module ${mod.id}`}
        </Typography>
        {subscribed ? (
          <Button
            size="small"
            variant={confirming ? "contained" : "outlined"}
            color="error"
            disableElevation
            disabled={busy}
            onClick={onCancel}
            sx={{ borderRadius: "3px", textTransform: "none", fontWeight: 600, minWidth: 96 }}
          >
            {busy ? <CircularProgress size={16} color="inherit" /> : confirming ? "Confirm cancel" : "Cancel"}
          </Button>
        ) : (
          <Button
            size="small"
            variant="contained"
            disableElevation
            disabled={busy}
            startIcon={busy ? null : <AddIcon fontSize="small" />}
            onClick={onSubscribe}
            sx={{ borderRadius: "3px", textTransform: "none", fontWeight: 600, minWidth: 96 }}
          >
            {busy ? <CircularProgress size={16} color="inherit" /> : "Subscribe"}
          </Button>
        )}
      </Box>
    </Box>
  );
}

function Grid({ children }) {
  return (
    <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: "repeat(2, minmax(0, 1fr))", md: "repeat(3, minmax(0, 1fr))" } }}>
      {children}
    </Box>
  );
}

export default function ModuleModalShell({ onClose, onChanged }) {
  const [allModules, setAllModules] = useState([]);
  const [subs, setSubs] = useState(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState(null);
  const [confirmId, setConfirmId] = useState(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const changed = useRef(false);
  const confirmTimer = useRef(null);

  useEffect(() => {
    (async () => {
      try {
        const [modsRes, subsRes] = await Promise.all([api.get("/subscription/modules"), api.get("/subscription/subscriptions")]);
        setAllModules(Array.isArray(modsRes.data) ? modsRes.data : []);
        setSubs(new Set((Array.isArray(subsRes.data) ? subsRes.data : []).map((s) => s.module_id)));
      } catch (e) {
        setError(e?.response?.data?.message || "Could not load modules. Try again later.");
      } finally {
        setLoading(false);
      }
    })();
    return () => clearTimeout(confirmTimer.current);
  }, []);

  const close = useCallback(() => {
    onClose?.();
    if (changed.current) onChanged?.();
  }, [onClose, onChanged]);

  const subscribe = async (id) => {
    setError("");
    setBusyId(id);
    try {
      await api.post("/subscription/subscribe", { moduleId: id });
      setSubs((prev) => new Set(prev).add(id));
      changed.current = true;
    } catch (e) {
      setError(e?.response?.data?.message || "Could not subscribe. Try again.");
    } finally {
      setBusyId(null);
    }
  };

  const cancel = async (id) => {
    if (confirmId !== id) {
      setConfirmId(id);
      clearTimeout(confirmTimer.current);
      confirmTimer.current = setTimeout(() => setConfirmId(null), CONFIRM_MS);
      return;
    }
    clearTimeout(confirmTimer.current);
    setConfirmId(null);
    setError("");
    setBusyId(id);
    try {
      await api.delete(`/subscription/subscriptions/${id}`);
      setSubs((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      changed.current = true;
    } catch (e) {
      setError(e?.response?.data?.message || "Could not cancel the subscription. Try again.");
    } finally {
      setBusyId(null);
    }
  };

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allModules.filter((m) => !q || `${m.name} ${m.description || ""}`.toLowerCase().includes(q));
  }, [allModules, query]);
  const subscribed = matches.filter((m) => subs.has(m.id));
  const available = matches.filter((m) => !subs.has(m.id));
  const subCount = allModules.filter((m) => subs.has(m.id)).length;

  const card = (m) => (
    <ModuleCard
      key={m.id}
      mod={m}
      subscribed={subs.has(m.id)}
      busy={busyId === m.id}
      confirming={confirmId === m.id}
      onSubscribe={() => subscribe(m.id)}
      onCancel={() => cancel(m.id)}
    />
  );

  const section = (title, list) =>
    list.length > 0 && (
      <Box sx={{ mb: 3 }}>
        <Typography component="h3" sx={{ fontSize: 15, fontWeight: 600, color: SHELL_UI.text, mb: 1.5 }}>
          {title} <Box component="span" sx={{ color: SHELL_UI.muted, fontWeight: 400 }}>· {list.length}</Box>
        </Typography>
        <Grid>{list.map(card)}</Grid>
      </Box>
    );

  return (
    <Dialog
      open
      onClose={close}
      fullWidth
      maxWidth="lg"
      aria-labelledby="manage-apps-title"
      PaperProps={{ sx: { borderRadius: "3px", overflow: "hidden", height: { md: "86vh" }, display: "flex", flexDirection: "column" } }}
    >
      <Box className="shell-dialog-header" sx={{ px: 3.5, pt: 3, pb: 2.5, bgcolor: "#fff", borderBottom: `1px solid ${SHELL_UI.border}`, display: "flex", gap: 2 }}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography sx={{ fontSize: 12, letterSpacing: "0.06em", color: SHELL_UI.muted, textTransform: "uppercase" }}>
            Applications
          </Typography>
          <Typography id="manage-apps-title" component="h2" sx={{ fontSize: 26, fontWeight: 500, color: SHELL_UI.text, lineHeight: 1.25 }}>
            Manage applications
          </Typography>
          <Typography sx={{ mt: 0.5, fontSize: 14, color: SHELL_UI.muted }}>
            {loading ? "Loading modules…" : `Your tenant subscribes to ${subCount} of ${allModules.length} modules.`}
          </Typography>
        </Box>
        <IconButton onClick={close} aria-label="Close" sx={{ alignSelf: "flex-start" }}>
          <CloseIcon />
        </IconButton>
      </Box>

      <Box className="shell-dialog-body" sx={{ flex: 1, overflowY: "auto", bgcolor: "#f5f7fa", px: 3.5, pt: 2.5, pb: 1 }}>
        <SearchPanel
          value={query}
          onChange={setQuery}
          placeholder="Search modules"
          start={
            <SegmentedTabs
              tabs={[
                { key: "all", label: `All · ${allModules.length}`, active: filter === "all", onClick: () => setFilter("all") },
                { key: "sub", label: `Subscribed · ${subCount}`, active: filter === "sub", onClick: () => setFilter("sub") },
                { key: "avail", label: `Available · ${allModules.length - subCount}`, active: filter === "avail", onClick: () => setFilter("avail") },
              ]}
            />
          }
        />
        {error && <Alert severity="error" onClose={() => setError("")} sx={{ mb: 2.5 }}>{error}</Alert>}
        {loading ? (
          <Box sx={{ display: "flex", justifyContent: "center", py: 6 }}><CircularProgress /></Box>
        ) : matches.length === 0 ? (
          <Typography sx={{ fontSize: 14, color: SHELL_UI.muted, py: 2 }}>
            {allModules.length === 0 ? "No modules are available." : "No modules match your search."}
          </Typography>
        ) : (
          <>
            {filter !== "avail" && section("Subscribed", subscribed)}
            {filter !== "sub" && section("Available", available)}
            {filter === "sub" && subscribed.length === 0 && (
              <Typography sx={{ fontSize: 14, color: SHELL_UI.muted, py: 2 }}>No subscribed modules match.</Typography>
            )}
            {filter === "avail" && available.length === 0 && (
              <Typography sx={{ fontSize: 14, color: SHELL_UI.muted, py: 2 }}>Every matching module is already subscribed.</Typography>
            )}
          </>
        )}
      </Box>

      <Box sx={{ px: 3.5, py: 1.75, bgcolor: "#fff", borderTop: `1px solid ${SHELL_UI.border}`, display: "flex", justifyContent: "flex-end" }}>
        <Button variant="outlined" onClick={close} sx={{ borderRadius: "3px", textTransform: "none", fontWeight: 600 }}>
          Done
        </Button>
      </Box>
    </Dialog>
  );
}
