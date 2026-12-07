// The records of one application: a list per table and, where it is switched on,
// an input form that is made from the fields of the table.
import React, { useCallback, useEffect, useState } from "react";
import { Alert, Box, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, MenuItem,
  Table, TableBody, TableCell, TableHead, TablePagination, TableRow, TextField, Typography } from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import api from "../../../services/api";
import { SHELL_UI } from "../../../shell/ui";

export const errorText = (e, fallback = "Something went wrong. Please try again.") => e?.response?.data?.error || fallback;
const SIZE = 25;

export function showValue(field, v) {
  if (v === null || v === undefined || v === "") return "–";
  if (field.type === "boolean" || typeof v === "boolean") return v === true || v === "true" ? "Yes" : "No";
  if (Array.isArray(v)) return `${v.length} item${v.length === 1 ? "" : "s"}`;
  if (typeof v === "object") return "…";
  if (field.type === "datetime" && !Number.isNaN(Date.parse(v))) return new Date(v).toLocaleString();
  const s = String(v);
  return s.length > 90 ? `${s.slice(0, 90)}…` : s;
}

const editable = (table) => table.fields.filter((f) => f.type !== "json" && !(table.source.type === "storage" && f.name === table.keyField));

function startValues(table, record) {
  return Object.fromEntries(editable(table).map((f) => {
    const v = record?.data?.[f.name];
    if (f.type === "boolean") return [f.name, v === true || v === "true"];
    if (f.type === "datetime" && v && !Number.isNaN(Date.parse(v))) {
      const d = new Date(v);
      return [f.name, new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)];
    }
    return [f.name, v ?? ""];
  }));
}

export function RecordDialog({ table, record, onClose, onSave }) {
  const [start] = useState(() => startValues(table, record));
  const [values, setValues] = useState(start);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (name, v) => setValues((old) => ({ ...old, [name]: v }));

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      // Only what was changed is sent, so other values keep their exact form.
      const changed = Object.fromEntries(Object.entries(values).filter(([k, v]) => !record || v !== start[k]).map(([k, v]) => {
        const f = table.fields.find((x) => x.name === k);
        return [k, f.type === "datetime" && v ? new Date(v).toISOString() : v];
      }));
      await onSave(changed);
    } catch (err) {
      setError(errorText(err, "The record could not be saved."));
      setBusy(false);
    }
  };

  return (
    <Dialog open onClose={busy ? undefined : onClose} fullWidth maxWidth="sm">
      <form onSubmit={submit} noValidate={false}>
        <DialogTitle>{record ? "Edit" : "New"} record: {table.label}</DialogTitle>
        <DialogContent>
          {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
          <Box sx={{ display: "grid", gap: 2, pt: 1, gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" } }}>
            {editable(table).map((f) => {
              if (f.type === "boolean") {
                return <FormControlLabel key={f.name} label={f.label} control={<Checkbox checked={Boolean(values[f.name])} onChange={(e) => set(f.name, e.target.checked)} />} />;
              }
              const date = f.type === "date" || f.type === "datetime";
              return (
                <TextField key={f.name} size="small" label={f.label} required={Boolean(f.required)} value={values[f.name]} onChange={(e) => set(f.name, e.target.value)}
                  select={f.type === "choice"} multiline={f.type === "longtext"} minRows={f.type === "longtext" ? 3 : undefined}
                  type={{ number: "number", date: "date", datetime: "datetime-local" }[f.type] || "text"}
                  inputProps={f.type === "number" ? { step: "any" } : undefined}
                  InputLabelProps={date ? { shrink: true } : undefined}
                  sx={f.type === "longtext" ? { gridColumn: "1 / -1" } : undefined}>
                  {f.type === "choice" ? ["", ...f.options].map((o) => <MenuItem key={o} value={o}>{o || "–"}</MenuItem>) : null}
                </TextField>
              );
            })}
          </Box>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="submit" variant="contained" disabled={busy}>Save</Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}

export default function TableData({ slug, tables, onChanged }) {
  const [name, setName] = useState(tables[0]?.name || "");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [data, setData] = useState({ total: 0, rows: [] });
  const [error, setError] = useState("");
  const [edit, setEdit] = useState(null); // { record } or { record: null } for a new one
  const [remove, setRemove] = useState(null);
  const table = tables.find((t) => t.name === name);
  const url = `/appbackendbuilder/run/${encodeURIComponent(slug)}/tables/${name}/records`;

  const load = useCallback(async () => {
    if (!name) return;
    try {
      const res = await api.get(url, { params: { search, page, size: SIZE } });
      setData(res.data);
      setError("");
    } catch (e) { setError(errorText(e, "The records could not be loaded.")); }
  }, [name, url, search, page]);
  useEffect(() => {
    const t = setTimeout(load, search ? 250 : 0);
    return () => clearTimeout(t);
  }, [load, search]);

  if (!table) return <Typography sx={{ p: 3 }}>This application has no tables.</Typography>;
  const columns = table.fields.filter((f) => f.type !== "json").slice(0, 7);

  const save = async (values) => {
    if (edit.record) await api.put(`${url}/${edit.record.id}`, { values, version: edit.record.version });
    else await api.post(url, { values });
    setEdit(null);
    onChanged?.();
    load();
  };
  const confirmRemove = async () => {
    try {
      await api.delete(`${url}/${remove.id}`, { params: { version: remove.version } });
      onChanged?.();
    } catch (e) { setError(errorText(e, "The record could not be deleted.")); }
    setRemove(null);
    load();
  };

  return (
    <Box className="shell-gutter" sx={{ p: { xs: 2, md: 3 }, height: "100%", overflow: "auto", boxSizing: "border-box", color: SHELL_UI.text }}>
      <Box sx={{ display: "flex", gap: 1.5, flexWrap: "wrap", alignItems: "center", mb: 2 }}>
        <TextField select size="small" label="Table" value={name} onChange={(e) => { setName(e.target.value); setPage(0); setSearch(""); }} sx={{ minWidth: 220, bgcolor: "#fff" }}>
          {tables.map((t) => <MenuItem key={t.name} value={t.name}>{t.label}</MenuItem>)}
        </TextField>
        <TextField size="small" placeholder="Search records" inputProps={{ "aria-label": "Search records" }} value={search} onChange={(e) => { setSearch(e.target.value); setPage(0); }} sx={{ width: 260, bgcolor: "#fff" }} />
        <Box sx={{ flex: 1 }} />
        {table.inputForm
          ? <Button variant="contained" startIcon={<AddIcon />} onClick={() => setEdit({ record: null })}>New record</Button>
          : <Typography sx={{ fontSize: 13, color: SHELL_UI.muted }}>These records are changed inside the application.</Typography>}
      </Box>
      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      <Box sx={{ bgcolor: "#fff", border: `1px solid ${SHELL_UI.border}`, borderRadius: SHELL_UI.radius, overflowX: "auto" }}>
        <Table size="small">
          <TableHead>
            <TableRow>
              {columns.map((f) => <TableCell key={f.name} sx={{ fontWeight: 600, whiteSpace: "nowrap" }}>{f.label}</TableCell>)}
              <TableCell sx={{ fontWeight: 600, whiteSpace: "nowrap" }}>Last change</TableCell>
              {table.inputForm && <TableCell />}
            </TableRow>
          </TableHead>
          <TableBody>
            {data.rows.map((r) => (
              <TableRow key={r.id} hover>
                {columns.map((f) => <TableCell key={f.name}>{showValue(f, r.data?.[f.name])}</TableCell>)}
                <TableCell sx={{ whiteSpace: "nowrap", color: SHELL_UI.muted }}>{new Date(r.updated_at).toLocaleString()}{r.updated_by ? ` · ${r.updated_by}` : ""}</TableCell>
                {table.inputForm && (
                  <TableCell align="right" sx={{ whiteSpace: "nowrap" }}>
                    <Button size="small" onClick={() => setEdit({ record: r })}>Edit</Button>
                    <Button size="small" color="error" onClick={() => setRemove(r)}>Delete</Button>
                  </TableCell>
                )}
              </TableRow>
            ))}
            {!data.rows.length && (
              <TableRow><TableCell colSpan={columns.length + 2} sx={{ py: 4, textAlign: "center", color: SHELL_UI.muted }}>{search ? "No records match your search." : "No records yet."}</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
        <TablePagination component="div" count={data.total} page={Math.min(page, Math.max(0, Math.ceil(data.total / SIZE) - 1))} rowsPerPage={SIZE} rowsPerPageOptions={[SIZE]} onPageChange={(_e, p) => setPage(p)} />
      </Box>
      {edit && <RecordDialog table={table} record={edit.record} onClose={() => setEdit(null)} onSave={save} />}
      <Dialog open={Boolean(remove)} onClose={() => setRemove(null)}>
        <DialogTitle>Delete this record?</DialogTitle>
        <DialogContent>It is removed from "{table.label}" for all users.</DialogContent>
        <DialogActions>
          <Button onClick={() => setRemove(null)}>Cancel</Button>
          <Button color="error" variant="contained" onClick={confirmRemove}>Delete</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
