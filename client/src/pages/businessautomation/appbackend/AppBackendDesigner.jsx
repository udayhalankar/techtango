// App Backend Builder: review one uploaded application, build its tables, publish it.
import React, { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Accordion, AccordionDetails, AccordionSummary, Alert, Box, Button, Checkbox, Chip, CircularProgress, Dialog, DialogActions, DialogContent,
  DialogTitle, FormControlLabel, IconButton, MenuItem, Snackbar, Switch, TextField, Typography } from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import PlayCircleOutlineIcon from "@mui/icons-material/PlayCircleOutline";
import api from "../../../services/api";
import { Section, ShellPage, ShellPageHeader, SHELL_UI, StatusChip } from "../../../shell/ui";
import { STATUS, UploadDialog } from "./AppBackendBuilder";
import SandboxFrame from "./SandboxFrame";
import ScanReport from "./ScanReport";
import UploadedAppRuntime from "./UploadedAppRuntime";
import { errorText } from "./TableData";

const TYPES = { text: "Text", longtext: "Long text", number: "Number", date: "Date", datetime: "Date and time", boolean: "Yes / no", choice: "Choice list", json: "Structured" };
const small = { "& .MuiInputBase-root": { fontSize: 13 }, "& .MuiInputBase-input": { py: 0.75 } };

const sourceText = (t) => {
  if (t.source.type === "storage") return "Saved by the application";
  if (t.source.type === "form") return `Form on ${t.source.page}`;
  return "Own input form";
};

function TableEditor({ table, built, count, onChange, onRemove }) {
  const set = (patch) => onChange({ ...table, ...patch });
  const setField = (i, patch) => set({ fields: table.fields.map((f, n) => (n === i ? { ...f, ...patch } : f)) });
  const addField = () => {
    let n = table.fields.length + 1;
    while (table.fields.some((f) => f.name === `field_${n}`)) n += 1;
    set({ fields: [...table.fields, { name: `field_${n}`, label: "", type: "text", fresh: true }] });
  };
  const own = table.source.type === "manual";
  const stored = table.source.type === "storage";
  return (
    <Accordion disableGutters elevation={0} sx={{ border: `1px solid ${SHELL_UI.border}`, "&:not(:last-of-type)": { borderBottom: 0 }, "&:before": { display: "none" }, opacity: table.include ? 1 : 0.65 }}>
      <AccordionSummary expandIcon={<ExpandMoreIcon />} sx={{ minHeight: 46, "& .MuiAccordionSummary-content": { my: 0.75, alignItems: "center", gap: 2, flexWrap: "wrap", minWidth: 0 } }}>
        <Typography sx={{ fontWeight: 600, fontSize: 14.5, minWidth: 160 }}>{table.label || "New table"}</Typography>
        <Typography sx={{ fontSize: 13, color: SHELL_UI.muted, flex: 1, minWidth: 140 }}>
          {sourceText(table)} · {table.fields.length ? `${table.fields.length} field${table.fields.length === 1 ? "" : "s"}` : "fields not known yet"}{count ? ` · ${count} record${count === 1 ? "" : "s"}` : ""}
        </Typography>
        {!table.include && <StatusChip label={stored ? "Kept as one value" : "Not used"} tone="neutral" />}
        {table.include && table.inputForm && <StatusChip label="Input form" tone="info" />}
      </AccordionSummary>
      <AccordionDetails sx={{ borderTop: `1px solid ${SHELL_UI.divider}`, pt: 2 }}>
        <Box sx={{ display: "flex", gap: 2, flexWrap: "wrap", alignItems: "center", mb: 2 }}>
          <TextField size="small" label="Table name" required value={table.label} onChange={(e) => set({ label: e.target.value })} inputProps={{ maxLength: 80 }} sx={{ width: 240 }} />
          <FormControlLabel control={<Switch size="small" checked={table.include} disabled={built && count > 0} onChange={(e) => set({ include: e.target.checked })} />}
            label={<Typography sx={{ fontSize: 13.5 }}>{stored ? "Save as separate records" : "Create this table"}</Typography>} />
          {!own && (
            <FormControlLabel control={<Switch size="small" checked={table.inputForm} onChange={(e) => set({ inputForm: e.target.checked })} />}
              label={<Typography sx={{ fontSize: 13.5 }}>Also offer an input form under Data</Typography>} />
          )}
          <Box sx={{ flex: 1 }} />
          {own && !built && <Button size="small" color="error" onClick={onRemove}>Remove table</Button>}
        </Box>
        {!table.fields.length && (
          <Typography sx={{ fontSize: 13.5, color: SHELL_UI.muted, mb: 1 }}>
            {stored ? "The fields are only known while the application runs. Records are saved completely in any case. Try the application and add a record to find the fields." : "Add the fields of this table."}
          </Typography>
        )}
        {table.fields.map((f, i) => (
          // The position is the identity here: names can be edited and are empty at first.
          // eslint-disable-next-line react/no-array-index-key
          <Box key={i} sx={{ display: "grid", gap: 1, alignItems: "center", mb: 0.75, gridTemplateColumns: { xs: "1fr 1fr 36px", md: "1.1fr 1.1fr 150px 110px 1.4fr 36px" } }}>
            <TextField size="small" sx={small} value={f.label} placeholder="Label" inputProps={{ "aria-label": `Label of field ${i + 1}`, maxLength: 120 }}
              onChange={(e) => {
                const label = e.target.value;
                // A field that was added here gets its technical name from the label.
                const name = label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60);
                const rename = f.fresh && name && !table.fields.some((x, n) => n !== i && x.name === name);
                setField(i, { label, ...(rename ? { name } : {}) });
              }} />
            <Typography noWrap title={f.name} sx={{ fontSize: 12.5, color: SHELL_UI.muted, fontFamily: "ui-monospace, Consolas, monospace" }}>{f.name}</Typography>
            <TextField select size="small" sx={small} value={f.type} inputProps={{ "aria-label": `Type of ${f.name}` }} onChange={(e) => setField(i, { type: e.target.value })}>
              {Object.entries(TYPES).map(([k, v]) => <MenuItem key={k} value={k}>{v}</MenuItem>)}
            </TextField>
            <FormControlLabel control={<Checkbox size="small" checked={Boolean(f.required)} onChange={(e) => setField(i, { required: e.target.checked })} />} label={<Typography sx={{ fontSize: 13 }}>Required</Typography>} />
            {f.type === "choice"
              ? <TextField size="small" sx={small} placeholder="Choices, separated by commas" inputProps={{ "aria-label": `Choices of ${f.name}` }} value={f.choices ?? (f.options || []).join(", ")}
                  onChange={(e) => setField(i, { choices: e.target.value, options: e.target.value.split(",").map((x) => x.trim()).filter(Boolean) })} />
              : <Box sx={{ display: { xs: "none", md: "block" } }} />}
            <IconButton size="small" aria-label={`Remove field ${f.label || f.name}`} onClick={() => set({ fields: table.fields.filter((_f, n) => n !== i) })}><DeleteOutlineIcon fontSize="small" /></IconButton>
          </Box>
        ))}
        <Button size="small" startIcon={<AddIcon />} onClick={() => addField()}>Add field</Button>
      </AccordionDetails>
    </Accordion>
  );
}

function StorageEditor({ area, tables, locked, onChange }) {
  const listed = tables.filter((t) => t.include && t.source.type === "storage" && t.source.key === area.key).map((t) => t.source.path);
  const parts = area.scope === "shared" && area.shape === "object" ? area.parts.filter((p) => !listed.includes(p)) : [];
  if (area.shape === "array" && listed.length) return null;
  return (
    <Box sx={{ py: 1.5, "&:not(:first-of-type)": { borderTop: `1px solid ${SHELL_UI.divider}` } }}>
      <Box sx={{ display: "flex", gap: 2, alignItems: "center", flexWrap: "wrap" }}>
        <Typography sx={{ flex: 1, minWidth: 180, fontSize: 13.5, fontFamily: "ui-monospace, Consolas, monospace", overflowWrap: "anywhere" }}>{area.key}{area.prefix ? "…" : ""}</Typography>
        <TextField select size="small" sx={{ ...small, width: 260 }} value={area.scope} disabled={locked} inputProps={{ "aria-label": `Who sees ${area.key}` }} onChange={(e) => onChange({ ...area, scope: e.target.value })}>
          <MenuItem value="shared">Shared with the organisation</MenuItem>
          <MenuItem value="personal">Separate for each user</MenuItem>
        </TextField>
      </Box>
      {parts.length > 0 && (
        <Box sx={{ display: "flex", gap: 0.75, flexWrap: "wrap", mt: 1.25 }}>
          {parts.map((p) => {
            const personal = area.personalParts.includes(p);
            return (
              <Chip key={p} size="small" label={`${p}: ${personal ? "each user" : "shared"}`} color={personal ? "primary" : "default"} variant="outlined" disabled={locked}
                onClick={() => onChange({ ...area, personalParts: personal ? area.personalParts.filter((x) => x !== p) : [...area.personalParts, p] })} />
            );
          })}
        </Box>
      )}
    </Box>
  );
}

// The application with a memory that is thrown away. What it saves shows its tables and fields.
function TryDialog({ id, name, onClose }) {
  const [app, setApp] = useState(null);
  const [error, setError] = useState("");
  const [start, setStart] = useState(null);
  const [keys, setKeys] = useState([]);
  const [problems, setProblems] = useState([]);
  const memory = useRef({ storage: {}, session: {}, page: "", hash: "" });
  const mount = () => setStart((s) => ({ no: (s?.no || 0) + 1, page: memory.current.page, hash: memory.current.hash, storage: { ...memory.current.storage }, session: { ...memory.current.session }, forms: [] }));

  useEffect(() => {
    api.get(`/appbackendbuilder/apps/${id}/preview`)
      .then(({ data }) => { memory.current.page = data.entry; setApp(data); mount(); })
      .catch((e) => setError(errorText(e, "The application could not be opened.")));
  }, [id]);

  const onMessage = (m) => {
    const put = (target) => { if (m.value === null) delete target[m.key]; else target[String(m.key)] = String(m.value); };
    if (m.type === "set") { put(memory.current.storage); setKeys(Object.keys(memory.current.storage)); }
    if (m.type === "session") put(memory.current.session);
    if (m.type === "hash") memory.current.hash = String(m.hash || "");
    if (m.type === "page" && Object.prototype.hasOwnProperty.call(app.pages, m.page)) { memory.current.page = m.page; memory.current.hash = String(m.hash || ""); mount(); }
    if (m.type === "reload") mount();
    if (m.type === "lost") { memory.current.hash = ""; mount(); }
    if (m.type === "problem" || m.type === "notice") setProblems((p) => (p.includes(m.text) || p.length > 8 ? p : [...p, String(m.text)]));
  };
  return (
    <Dialog open fullScreen onClose={() => onClose(memory.current.storage)}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 2, px: 2, py: 1, borderBottom: `1px solid ${SHELL_UI.border}`, flexWrap: "wrap" }}>
        <Typography component="h2" sx={{ fontWeight: 600 }}>Try {name}</Typography>
        <Typography sx={{ flex: 1, fontSize: 13, color: SHELL_UI.muted, minWidth: 240 }}>
          Add a record on each screen. We learn the fields from it. Nothing you enter here is kept.
          {keys.length ? ` Saved so far: ${keys.join(", ")}.` : ""}
        </Typography>
        <Button variant="contained" size="small" onClick={() => onClose(memory.current.storage)}>Done</Button>
      </Box>
      {problems.length > 0 && (
        <Alert severity="warning" sx={{ borderRadius: 0, maxHeight: 110, overflow: "auto" }}>
          The application reported: {problems.join(" · ")}
        </Alert>
      )}
      <Box sx={{ flex: 1, minHeight: 0 }}>
        {error && <Alert severity="error" sx={{ m: 2 }}>{error}</Alert>}
        {start ? <SandboxFrame key={start.no} app={app} start={start} onMessage={onMessage} title={name} /> : !error && <Box sx={{ p: 6, textAlign: "center" }}><CircularProgress size={28} /></Box>}
      </Box>
    </Dialog>
  );
}

export default function AppBackendDesigner() {
  const { id } = useParams();
  const navigate = useNavigate();
  const url = `/appbackendbuilder/apps/${id}`;
  const [app, setApp] = useState(null);
  const [form, setForm] = useState(null); // { name, description, design }
  const [changed, setChanged] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState("");
  const [dialog, setDialog] = useState(""); // try | upload | open | delete | clear

  const show = useCallback((data) => {
    setApp(data);
    setForm({ name: data.name, description: data.description, design: data.design });
    setChanged(false);
  }, []);
  useEffect(() => {
    api.get(url).then(({ data }) => show(data)).catch((e) => setError(errorText(e, "The application could not be loaded.")));
  }, [url, show]);

  const edit = (patch) => { setForm((f) => ({ ...f, ...patch })); setChanged(true); };
  const setTable = (i, t) => edit({ design: { ...form.design, tables: form.design.tables.map((x, n) => (n === i ? t : x)) } });
  const act = async (label, work, done) => {
    setBusy(label);
    try {
      const data = await work();
      if (data) show(data);
      if (done) setNotice({ severity: "success", text: done });
      return true;
    } catch (e) {
      setNotice({ severity: "error", text: errorText(e) });
      return false;
    } finally { setBusy(""); }
  };
  const saveDesign = () => api.put(`${url}/design`, form).then((r) => r.data);
  const post = (what) => api.post(`${url}/${what}`).then((r) => r.data);

  const afterTry = async (samples) => {
    setDialog("");
    if (!Object.keys(samples).length) return;
    try {
      // Values are not needed, only names and types: long texts are cut to keep the request small.
      const { data } = await api.post(`${url}/learn`, { design: form.design, samples: shorten(samples) });
      if (JSON.stringify(data.design) !== JSON.stringify(form.design)) {
        edit({ design: data.design });
        setNotice({ severity: "success", text: "New tables or fields were found. Please check them." });
      } else setNotice({ severity: "info", text: "Nothing new was found." });
    } catch (e) { setNotice({ severity: "error", text: errorText(e) }); }
  };

  const addTable = () => {
    let n = 1;
    while (form.design.tables.some((t) => t.name === `table_${n}`)) n += 1;
    edit({ design: { ...form.design, tables: [...form.design.tables, { name: `table_${n}`, fresh: true, label: "", include: true, inputForm: true, keyField: null, source: { type: "manual" }, fields: [{ name: "name", label: "Name", type: "text", required: true }] }] } });
  };

  if (error) return <ShellPage><Alert severity="error">{error}</Alert></ShellPage>;
  if (!app || !form) return <Box sx={{ p: 8, textAlign: "center" }}><CircularProgress size={28} /></Box>;
  if (dialog === "open") return <UploadedAppRuntime slug={app.slug} backLabel="Back to the review" onBack={() => { setDialog(""); api.get(url).then(({ data }) => show(data)).catch(() => {}); }} />;

  const toBuild = app.hasDraft || changed;
  const total = Object.values(app.records).reduce((a, b) => a + b, 0);
  const warnings = app.report.findings.filter((f) => f.level === "warn").length;
  const { tables, storage } = form.design;
  const steps = [["Upload and scan", true], ["Review", !toBuild], ["Build", app.built && !toBuild], ["Publish", app.status === "published"]];
  const now = steps.findIndex(([, done]) => !done);

  return (
    <ShellPage>
      <ShellPageHeader
        title={app.name}
        description={app.status === "published" ? "Published under Custom Applications for your organisation." : "Check what we found, build the tables, try the result and publish it."}
        actions={(
          <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap", justifyContent: { sm: "flex-end" } }}>
            <Button startIcon={<PlayCircleOutlineIcon />} variant="outlined" onClick={() => setDialog("try")}>Try the application</Button>
            {app.built && <Button variant="outlined" onClick={() => setDialog("open")}>Open with saved data</Button>}
            {toBuild && (
              <Button variant="contained" disabled={Boolean(busy)} onClick={() => act("build", async () => { if (changed) await saveDesign(); return post("build"); }, "The tables and APIs are ready.")}>
                {busy === "build" ? "Building…" : app.built ? "Build the changes" : "Build"}
              </Button>
            )}
            {!toBuild && app.status === "ready" && <Button variant="contained" disabled={Boolean(busy)} onClick={() => act("publish", () => post("publish"), "Published. Your users find it under Custom Applications.")}>Publish</Button>}
            {app.status === "published" && <Button variant={toBuild ? "outlined" : "contained"} component="a" href={`/customapps/${encodeURIComponent(app.slug)}`} target="_blank" rel="noopener noreferrer">Open</Button>}
          </Box>
        )}
      />

      <Box component="ol" aria-label="Progress" sx={{ listStyle: "none", m: 0, mb: 3, p: 0, display: "flex", gap: 1, flexWrap: "wrap" }}>
        {steps.map(([label, done], i) => (
          <Box component="li" key={label} aria-current={i === now ? "step" : undefined}
            sx={{ flex: "1 1 150px", borderTop: `3px solid ${done ? "#1f6f43" : i === now ? "#0879df" : SHELL_UI.border}`, pt: 0.75, fontSize: 13.5, fontWeight: i === now ? 600 : 400, color: done || i === now ? SHELL_UI.text : SHELL_UI.muted }}>
            {i + 1}. {label}{done ? " ✓" : ""}
          </Box>
        ))}
      </Box>

      <Section title="Application" action={<StatusChip label={STATUS[app.status].label} tone={STATUS[app.status].tone} />}>
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", md: "1fr 2fr" } }}>
          <TextField size="small" label="Application name" required value={form.name} onChange={(e) => edit({ name: e.target.value })} inputProps={{ maxLength: 80 }} />
          <TextField size="small" label="Description" value={form.description} onChange={(e) => edit({ description: e.target.value })} inputProps={{ maxLength: 300 }} />
        </Box>
        <Typography sx={{ mt: 2, fontSize: 13.5, color: SHELL_UI.muted }}>
          Database name: {app.databaseName}. {app.summary.pages.length} page{app.summary.pages.length === 1 ? "" : "s"}, {app.summary.files} files, {(app.summary.bytes / 1048576).toFixed(1)} MB
        </Typography>
        {app.summary.notes.map((n) => <Alert key={n} severity="info" sx={{ mt: 1.5 }}>{n}</Alert>)}
      </Section>

      <Section title="Security scan" subtitle={warnings ? `Passed, with ${warnings} point${warnings === 1 ? "" : "s"} to check.` : "Passed."}>
        <ScanReport report={app.report} />
        <Typography sx={{ mt: 1.5, fontSize: 13, color: SHELL_UI.muted }}>
          The published application also runs in isolation: it has no internet access and cannot see the sign-in or other applications.
        </Typography>
      </Section>

      <Section title="Tables" subtitle="Each list of records gets its own table with read, add, change and delete APIs."
        action={<Button startIcon={<AddIcon />} size="small" onClick={addTable}>Add table</Button>}>
        {!tables.length && <Typography sx={{ fontSize: 14, color: SHELL_UI.muted }}>No lists of records were found. Try the application, or add a table with its own input form.</Typography>}
        {tables.map((t, i) => (
          <TableEditor key={t.name} table={t} built={app.builtTables.includes(t.name)} count={app.records[t.name] || 0} onChange={(x) => setTable(i, x)}
            onRemove={() => edit({ design: { ...form.design, tables: tables.filter((_t, n) => n !== i) } })} />
        ))}
      </Section>

      {storage.length > 0 && (
        <Section title="Other saved values" subtitle="Settings and counters. Choose which ones all users share and which ones each user has separately. This is fixed after the first build.">
          {storage.map((s, i) => (
            <StorageEditor key={s.key} area={s} tables={tables} locked={app.builtStorage.includes(s.key)} onChange={(x) => edit({ design: { ...form.design, storage: storage.map((o, n) => (n === i ? x : o)) } })} />
          ))}
        </Section>
      )}

      <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
        <Button variant="outlined" disabled={!changed || Boolean(busy)} onClick={() => act("save", saveDesign, "Saved. Build the changes to use them.")}>Save the review</Button>
        <Button variant="outlined" disabled={Boolean(busy) || changed} onClick={() => setDialog("upload")}>Upload a new version</Button>
        <Box sx={{ flex: 1 }} />
        {app.status === "published" && <Button disabled={Boolean(busy)} onClick={() => act("unpublish", () => post("unpublish"), "Users can no longer open the application. The data is kept.")}>Unpublish</Button>}
        {app.status !== "published" && app.built && <Button color="error" disabled={Boolean(busy)} onClick={() => setDialog("clear")}>Clear test data</Button>}
        {app.status !== "published" && <Button color="error" disabled={Boolean(busy)} onClick={() => setDialog("delete")}>Delete application</Button>}
      </Box>

      {dialog === "try" && <TryDialog id={app.id} name={app.name} onClose={afterTry} />}
      {dialog === "upload" && <UploadDialog app={app} onClose={() => setDialog("")} onDone={(data) => { setDialog(""); show(data); setNotice({ severity: "success", text: "The new version passed the scan. Check the tables and build the changes." }); }} />}
      <Dialog open={dialog === "delete" || dialog === "clear"} onClose={() => setDialog("")}>
        <DialogTitle>{dialog === "delete" ? `Delete ${app.name}?` : "Clear all data of this application?"}</DialogTitle>
        <DialogContent>
          {dialog === "delete" ? "The application, its tables" : "All"} {dialog === "delete" ? `and ${total} record${total === 1 ? "" : "s"}` : `${total} record${total === 1 ? "" : "s"} and all saved settings`} are removed. This cannot be undone.
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDialog("")}>Cancel</Button>
          <Button color="error" variant="contained" disabled={Boolean(busy)} onClick={async () => {
            const what = dialog;
            setDialog("");
            if (what === "clear") await act("clear", () => post("clear-data"), "All data was cleared.");
            else if (await act("delete", () => api.delete(url).then(() => null))) navigate("/appbackendbuilder");
          }}>{dialog === "delete" ? "Delete" : "Clear data"}</Button>
        </DialogActions>
      </Dialog>
      <Snackbar open={Boolean(notice)} autoHideDuration={notice?.severity === "error" ? 10000 : 5000} onClose={(_e, why) => { if (why !== "clickaway") setNotice(null); }}>
        {notice ? <Alert severity={notice.severity} variant="filled" onClose={() => setNotice(null)}>{notice.text}</Alert> : undefined}
      </Snackbar>
    </ShellPage>
  );
}

// Keeps structure and value types, but not attachments or hundreds of similar records.
export function shorten(samples) {
  const cut = (v, depth) => {
    if (typeof v === "string") return v.length > 60 ? v.slice(0, 60) : v;
    if (Array.isArray(v)) return depth > 3 ? [] : v.slice(0, 100).map((x) => cut(x, depth + 1));
    if (v && typeof v === "object") return depth > 3 ? {} : Object.fromEntries(Object.entries(v).slice(0, 200).map(([k, x]) => [k, cut(x, depth + 1)]));
    return v;
  };
  return Object.fromEntries(Object.entries(samples).map(([k, text]) => {
    try { return [k, JSON.stringify(cut(JSON.parse(text), 0))]; } catch { return [k, text.slice(0, 60)]; }
  }));
}
