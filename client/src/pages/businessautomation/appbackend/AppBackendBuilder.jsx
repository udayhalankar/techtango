// App Backend Builder: list of uploaded applications and the upload dialog.
import React, { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, LinearProgress, Snackbar, TextField, Typography } from "@mui/material";
import DnsOutlinedIcon from "@mui/icons-material/DnsOutlined";
import UploadFileIcon from "@mui/icons-material/UploadFile";
import api from "../../../services/api";
import DatabaseNameField, { useDatabaseName } from "../../../components/DatabaseNameField";
import ModuleTileGrid from "../../../components/ModuleTileGrid";
import { SHELL_UI } from "../../../shell/ui";
import RemoveAppDialog from "./RemoveAppDialog";
import ScanReport from "./ScanReport";
import { errorText } from "./TableData";

export const STATUS = {
  draft: { label: "In review", tone: "warn" },
  ready: { label: "Ready to publish", tone: "info" },
  published: { label: "Published", tone: "good" },
};

/** app: null for a new application, or { id, name } to upload a new version. */
export function UploadDialog({ app, onClose, onDone }) {
  const [name, setName] = useState(app?.name || "");
  const db = useDatabaseName(app ? "" : name);
  const [description, setDescription] = useState("");
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [report, setReport] = useState(null);

  const choose = (f) => {
    if (!f) return;
    setFile(f);
    setError("");
    setReport(null);
    if (!name) setName(f.name.replace(/\.(zip|html?)$/i, "").replace(/[_-]+/g, " ").trim());
  };
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    setReport(null);
    const form = new FormData();
    form.append("name", name);
    form.append("description", description);
    if (app) form.append("appId", app.id);
    else form.append("databaseName", db.name);
    form.append("file", file); // last, so that the other fields are read first
    try {
      const { data } = await api.post("/appbackendbuilder/apps", form);
      onDone(data);
    } catch (err) {
      setError(errorText(err, "The file could not be uploaded."));
      setReport(err?.response?.data?.report || null);
      setBusy(false);
    }
  };

  return (
    <Dialog open onClose={busy ? undefined : onClose} fullWidth maxWidth="sm">
      <form onSubmit={submit}>
        <DialogTitle>{app ? `Upload a new version of ${app.name}` : "Upload an application"}</DialogTitle>
        <DialogContent>
          <Box component="label" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); choose(e.dataTransfer.files?.[0]); }}
            sx={{ display: "block", p: 3, textAlign: "center", border: "1.5px dashed #9fb7cc", borderRadius: SHELL_UI.radius, cursor: "pointer", bgcolor: "#f8fafc",
              "&:hover, &:focus-within": { borderColor: "#0879df" } }}>
            <input type="file" accept=".html,.htm,.zip" hidden aria-label="Application file" onChange={(e) => choose(e.target.files?.[0])} />
            <UploadFileIcon sx={{ fontSize: 32, color: "#0879df" }} />
            <Typography sx={{ fontWeight: 600 }}>{file ? file.name : "Choose a file or drop it here"}</Typography>
            <Typography sx={{ fontSize: 13, color: SHELL_UI.muted }}>One HTML file, or a ZIP with index.html and its CSS, JavaScript, images and fonts. Up to 25 MB.</Typography>
            <Typography sx={{ fontSize: 13, color: SHELL_UI.muted, mt: 0.5 }}>
              To show the signed-in user and the tenant, the application can use <code>window.AUGMIS.user.name</code> and <code>window.AUGMIS.tenant.name</code>,
              or a tag such as <code>{'<span data-augmis="user.name"></span>'}</code>.
            </Typography>
          </Box>
          <TextField label="Application name" required fullWidth size="small" value={name} onChange={(e) => setName(e.target.value)} inputProps={{ maxLength: 80 }} sx={{ mt: 2.5 }} />
          {!app && <DatabaseNameField db={db} note=". With several lists: one table for each list, starting with this name." sx={{ mt: 2 }} />}
          {!app && <TextField label="Description" fullWidth size="small" value={description} onChange={(e) => setDescription(e.target.value)} inputProps={{ maxLength: 300 }} sx={{ mt: 2 }} />}
          <Typography sx={{ mt: 2, fontSize: 13, color: SHELL_UI.muted }}>
            The file is checked for harmful content first. {app ? "Your tables, records and settings stay. " : ""}Nothing is published until you say so.
          </Typography>
          {busy && <LinearProgress sx={{ mt: 2 }} aria-label="Checking the application" />}
          {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
          {report && <Box sx={{ mt: 2 }}><ScanReport report={report} /></Box>}
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="submit" variant="contained" disabled={busy || !file || !name.trim() || (!app && !db.ok)}>{busy ? "Checking…" : "Upload and check"}</Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}

export default function AppBackendBuilder() {
  const navigate = useNavigate();
  const [apps, setApps] = useState([]);
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [removing, setRemoving] = useState(null);
  const [showHidden, setShowHidden] = useState(false);
  const [notice, setNotice] = useState("");

  const load = useCallback(() => api.get("/appbackendbuilder/apps")
    .then(({ data }) => { setApps(data); setError(""); })
    .catch((e) => setError(errorText(e, "The applications could not be loaded."))), []);
  useEffect(() => { load(); }, [load]);

  const hiddenCount = apps.filter((a) => a.hidden).length;
  const inHidden = showHidden && hiddenCount > 0;
  const tiles = apps.filter((a) => a.hidden === inHidden).map((a) => ({
    id: a.id,
    label: a.name,
    desc: [a.hidden ? "Hidden" : STATUS[a.status].label + (a.has_draft && a.status !== "draft" ? ", changes not built yet" : ""),
      a.tables.length ? `${a.tables.length} table${a.tables.length === 1 ? "" : "s"}: ${a.tables.slice(0, 4).join(", ")}${a.tables.length > 4 ? ", …" : ""}` : a.description].filter(Boolean).join(" · "),
    to: a.hidden ? undefined : `/appbackendbuilder/${a.id}`,
    action: { label: a.hidden ? "Show or delete" : "Remove", onClick: () => setRemoving(a) },
    Icon: DnsOutlinedIcon,
    iconColor: "#0f766e",
  }));

  return (
    <>
      <ModuleTileGrid
        compact
        title="App Backend Builder"
        subtitle="Upload your HTML application. We add the database, the APIs and the sign-in, and publish it under Custom Applications."
        tiles={tiles}
        searchPlaceholder="Search applications"
        primaryAction={error ? undefined : { label: "Upload application", onClick: () => setUploading(true) }}
        controls={hiddenCount ? (
          <Button onClick={() => setShowHidden(!inHidden)}>{inHidden ? "Back to all applications" : `Hidden applications (${hiddenCount})`}</Button>
        ) : undefined}
      >
        {error && <Alert severity="info" sx={{ mb: 2 }}>{error}</Alert>}
      </ModuleTileGrid>
      {removing && <RemoveAppDialog app={removing} onClose={() => setRemoving(null)} onDone={(text) => { setRemoving(null); setNotice(text); load(); }} />}
      <Snackbar open={Boolean(notice)} autoHideDuration={5000} onClose={() => setNotice("")} message={notice} />
      {uploading && <UploadDialog app={null} onClose={() => setUploading(false)} onDone={(app) => navigate(`/appbackendbuilder/${app.id}`)} />}
    </>
  );
}
