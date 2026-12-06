// client/src/pages/admin/DisplaySettings.jsx
// Administration → Settings → Display settings.
// Choose which top-menu items the tenant sees. Applies to everyone in the
// tenant, in both layouts. Hiding an item only removes it from the menu; the
// pages and their subscription checks are unchanged.
import React, { useEffect, useMemo, useState } from "react";
import { Alert, Box, Button, Checkbox, CircularProgress, FormControlLabel, Stack, Typography } from "@mui/material";
import api from "../../services/api";
import { MODULES } from "../../shell/navigation";
import { HIDEABLE_MENU_KEYS, saveHiddenMenuItems } from "../../shell/menuSettings";

const HINTS = {
  home: "Greeting, work items and your applications",
  assignments: "Workflow and direct assignments",
  forms: "Master and update forms",
  ba: "Builders, data tables, workflows and dashboards",
  rms: "Physical records management",
  admin: "Always shown to administrators, so this page stays reachable",
};

export default function DisplaySettings() {
  const [hidden, setHidden] = useState([]);
  const [saved, setSaved] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    api
      .get("/display-settings")
      .then((res) => {
        const list = Array.isArray(res.data?.hiddenMenuItems) ? res.data.hiddenMenuItems : [];
        setHidden(list);
        setSaved(list);
      })
      .catch((e) => setError(e?.response?.data?.message || "Could not load display settings."))
      .finally(() => setLoading(false));
  }, []);

  const dirty = useMemo(() => [...hidden].sort().join() !== [...saved].sort().join(), [hidden, saved]);
  const shownCount = MODULES.filter((m) => !hidden.includes(m.key)).length;

  const toggle = (key) => {
    setNotice("");
    setHidden((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  };

  const save = async () => {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const list = await saveHiddenMenuItems(hidden);
      setHidden(list);
      setSaved(list);
      setNotice("Saved. The top menu is updated for everyone in your tenant.");
    } catch (e) {
      setError(e?.response?.data?.message || "Could not save display settings.");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <Box sx={{ display: "flex", justifyContent: "center", py: 4 }}><CircularProgress size={28} /></Box>;
  }

  return (
    <Box sx={{ py: 1 }}>
      <Typography sx={{ fontSize: 15, fontWeight: 600, mb: 0.5 }}>Top menu items</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        Choose which items appear in the top menu for everyone in your tenant. A hidden item is only removed
        from the menu: its pages still work, and items for modules you don't subscribe to stay hidden anyway.
      </Typography>

      {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError("")}>{error}</Alert>}
      {notice && <Alert severity="success" sx={{ mb: 2 }} onClose={() => setNotice("")}>{notice}</Alert>}

      <Box sx={{ border: "1px solid #e2e6f0", borderRadius: "5px" }}>
        {MODULES.map((m, i) => {
          const locked = !HIDEABLE_MENU_KEYS.includes(m.key);
          return (
            <Box key={m.key} sx={{ px: 2, py: 0.75, borderTop: i ? "1px solid #eef1f6" : "none" }}>
              <FormControlLabel
                sx={{ m: 0, width: "100%", alignItems: "flex-start" }}
                control={
                  <Checkbox
                    checked={locked || !hidden.includes(m.key)}
                    disabled={locked || saving}
                    onChange={() => toggle(m.key)}
                    sx={{ mt: -0.5 }}
                  />
                }
                label={
                  <Box sx={{ pt: 0.5 }}>
                    <Typography sx={{ fontSize: 14, fontWeight: 600 }}>{m.label}</Typography>
                    <Typography sx={{ fontSize: 12.5, color: "text.secondary" }}>{HINTS[m.key] || m.to}</Typography>
                  </Box>
                }
              />
            </Box>
          );
        })}
      </Box>

      <Stack direction="row" spacing={1.5} alignItems="center" justifyContent="flex-end" sx={{ mt: 2 }}>
        <Typography variant="body2" color="text.secondary" sx={{ flex: 1 }}>
          {shownCount} of {MODULES.length} items shown
        </Typography>
        <Button disabled={!dirty || saving} onClick={() => { setHidden(saved); setNotice(""); }} sx={{ textTransform: "none" }}>
          Reset
        </Button>
        <Button variant="contained" disableElevation disabled={!dirty || saving} onClick={save}
          sx={{ textTransform: "none", fontWeight: 600, minWidth: 96 }}>
          {saving ? <CircularProgress size={18} color="inherit" /> : "Save"}
        </Button>
      </Stack>
    </Box>
  );
}
