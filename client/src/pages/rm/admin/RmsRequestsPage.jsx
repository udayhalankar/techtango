// src/pages/rm/admin/RmsRequestsPage.jsx
import React from "react";
import { Link } from "react-router-dom";
import {
  Box, Button, Card, CardContent, MenuItem, Table, TableBody, TableCell, TableHead, TableRow, TextField,
} from "@mui/material";
import { LoadState, PageHeader, fmtDate, pretty, useRmsAdmin } from "./parts";

export default function RmsRequestsPage() {
  const { data, loading, error } = useRmsAdmin("requests");
  const [q, setQ] = React.useState("");
  const [status, setStatus] = React.useState("");
  const [type, setType] = React.useState("");

  const items = React.useMemo(() => data?.items || [], [data]);
  const statuses = React.useMemo(() => [...new Set(items.map((r) => r.request_status).filter(Boolean))].sort(), [items]);
  const types = React.useMemo(() => [...new Set(items.map((r) => r.request_type).filter(Boolean))].sort(), [items]);

  const rows = items.filter((r) => {
    if (status && r.request_status !== status) return false;
    if (type && r.request_type !== type) return false;
    if (!q) return true;
    const hay = `${r.request_id} ${r.request_type} ${r.request_status} ${r.subtenant || ""} ${r.request_category || ""}`.toLowerCase();
    return hay.includes(q.toLowerCase());
  });

  return (
    <Box>
      <PageHeader
        title="RMS Requests"
        subtitle="Every request across retrieval, refiling, inward and audit"
        actions={
          <Box sx={{ display: "flex", gap: 1 }}>
            <Button component={Link} to="/submitrequest" variant="contained">New request</Button>
            <Button component={Link} to="/processrequest" variant="outlined">Process requests</Button>
          </Box>
        }
      />
      <Card variant="outlined" sx={{ mb: 1 }}>
        <CardContent sx={{ display: "flex", gap: 1, flexWrap: "wrap", alignItems: "center" }}>
          <TextField size="small" select label="Status" value={status} onChange={(e) => setStatus(e.target.value)} sx={{ minWidth: 220 }}>
            <MenuItem value="">All statuses</MenuItem>
            {statuses.map((s) => <MenuItem key={s} value={s}>{pretty(s)}</MenuItem>)}
          </TextField>
          <TextField size="small" select label="Type" value={type} onChange={(e) => setType(e.target.value)} sx={{ minWidth: 180 }}>
            <MenuItem value="">All types</MenuItem>
            {types.map((t) => <MenuItem key={t} value={t}>{t}</MenuItem>)}
          </TextField>
          <TextField size="small" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} sx={{ width: 260, ml: "auto" }} />
        </CardContent>
      </Card>
      <LoadState loading={loading} error={error}>
        <Card variant="outlined">
          <Table size="small">
            <TableHead>
              <TableRow>
                {["#", "Type", "Category", "Status", "Subtenant", "Qty", "Created", "Closed"].map((h) => (
                  <TableCell key={h} sx={{ fontWeight: 700 }}>{h}</TableCell>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.request_id}>
                  <TableCell>{r.request_id}</TableCell>
                  <TableCell>{r.request_type}</TableCell>
                  <TableCell>{r.request_category}</TableCell>
                  <TableCell>{pretty(r.request_status)}</TableCell>
                  <TableCell>{r.subtenant}</TableCell>
                  <TableCell>{r.material_qty ?? ""}</TableCell>
                  <TableCell>{fmtDate(r.date_created)}</TableCell>
                  <TableCell>{r.request_close_date || ""}</TableCell>
                </TableRow>
              ))}
              {!rows.length && <TableRow><TableCell colSpan={8}>No matching requests</TableCell></TableRow>}
            </TableBody>
          </Table>
        </Card>
        <Box sx={{ mt: 1, color: "#666", fontSize: 13 }}>{rows.length} of {items.length} requests</Box>
      </LoadState>
    </Box>
  );
}
