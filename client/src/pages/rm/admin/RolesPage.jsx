// src/pages/rm/admin/RolesPage.jsx
import React from "react";
import {
  Alert, Box, Card, CardContent, Chip, MenuItem, Snackbar, Table, TableBody, TableCell, TableHead, TableRow, TextField,
} from "@mui/material";
import api from "../../../services/api";
import { AdminOnly, LoadState, PageHeader, useRmsAdmin } from "./parts";

const ROLE_HELP = {
  admin: "Full access, including tenants, roles and database settings",
  tenant_admin: "Administers their own tenant",
  manager: "Team lead; same access as a user today",
  user: "Standard access",
};

function RolesTable() {
  const { data, loading, error, reload } = useRmsAdmin("users");
  const [q, setQ] = React.useState("");
  const [saving, setSaving] = React.useState(null);
  const [snack, setSnack] = React.useState(null);

  const roles = data?.roles || ["admin", "tenant_admin", "manager", "user"];
  const rows = (data?.items || []).filter((u) =>
    !q || `${u.firstname || ""} ${u.lastname || ""} ${u.email || ""} ${u.role}`.toLowerCase().includes(q.toLowerCase())
  );

  const changeRole = async (user, role) => {
    if (role === user.role) return;
    if (!window.confirm(`Change ${user.email} from "${user.role}" to "${role}"?`)) return;
    setSaving(user.id);
    try {
      await api.patch(`/rmsadmin/users/${user.id}/role`, { role });
      setSnack({ sev: "success", msg: `${user.email} is now ${role}` });
      reload();
    } catch (e) {
      setSnack({ sev: "error", msg: e?.response?.data?.error || e.message });
    } finally {
      setSaving(null);
    }
  };

  return (
    <>
      <Card variant="outlined" sx={{ mb: 1 }}>
        <CardContent sx={{ display: "flex", gap: 1, flexWrap: "wrap", alignItems: "center" }}>
          {roles.map((r) => (
            <Chip key={r} size="small" label={`${r}: ${ROLE_HELP[r] || ""}`} variant="outlined" />
          ))}
          <TextField size="small" placeholder="Search users" value={q} onChange={(e) => setQ(e.target.value)} sx={{ width: 260, ml: "auto" }} />
        </CardContent>
      </Card>
      <LoadState loading={loading} error={error}>
        <Card variant="outlined">
          <Table size="small">
            <TableHead>
              <TableRow>
                {["Name", "Email", "Tenant", "Active", "Role"].map((h) => (
                  <TableCell key={h} sx={{ fontWeight: 700 }}>{h}</TableCell>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((u) => (
                <TableRow key={u.id}>
                  <TableCell>{[u.firstname, u.lastname].filter(Boolean).join(" ")}</TableCell>
                  <TableCell>{u.email}</TableCell>
                  <TableCell>{u.tenantname || ""}</TableCell>
                  <TableCell>{u.is_active === false ? "No" : "Yes"}</TableCell>
                  <TableCell sx={{ width: 190 }}>
                    <TextField
                      select size="small" fullWidth value={u.role} disabled={saving === u.id}
                      onChange={(e) => changeRole(u, e.target.value)}
                      inputProps={{ "aria-label": `Role for ${u.email}` }}
                    >
                      {roles.map((r) => <MenuItem key={r} value={r}>{r}</MenuItem>)}
                    </TextField>
                  </TableCell>
                </TableRow>
              ))}
              {!rows.length && <TableRow><TableCell colSpan={5}>No users found</TableCell></TableRow>}
            </TableBody>
          </Table>
        </Card>
      </LoadState>
      <Snackbar open={!!snack} autoHideDuration={4000} onClose={() => setSnack(null)}>
        {snack ? <Alert severity={snack.sev} onClose={() => setSnack(null)}>{snack.msg}</Alert> : <span />}
      </Snackbar>
    </>
  );
}

export default function RolesPage() {
  return (
    <Box>
      <PageHeader title="Roles Management" subtitle="Who can administer the application" />
      <AdminOnly><RolesTable /></AdminOnly>
    </Box>
  );
}
