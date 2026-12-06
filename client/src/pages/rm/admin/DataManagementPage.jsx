// src/pages/rm/admin/DataManagementPage.jsx
import React from "react";
import { Link } from "react-router-dom";
import { Alert, Box, Button, Card, Table, TableBody, TableCell, TableHead, TableRow } from "@mui/material";
import { LoadState, PageHeader, useRmsAdmin } from "./parts";

export default function DataManagementPage() {
  const { data, loading, error } = useRmsAdmin("data-summary");
  const items = data?.items || [];
  const untagged = items.reduce((a, r) => a + (r.withoutTenant || 0), 0);

  return (
    <Box>
      <PageHeader title="Data Management" subtitle="What the RMS holds, and where to manage each data set" />
      <LoadState loading={loading} error={error}>
        {untagged > 0 && (
          <Alert severity="warning" sx={{ mb: 2 }}>
            {untagged} records have no tenant assigned. They are visible to every RMS user until they are tagged.
          </Alert>
        )}
        <Card variant="outlined">
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell sx={{ fontWeight: 700 }}>Data set</TableCell>
                <TableCell sx={{ fontWeight: 700 }} align="right">Records</TableCell>
                <TableCell sx={{ fontWeight: 700 }} align="right">Without tenant</TableCell>
                <TableCell sx={{ fontWeight: 700 }} />
              </TableRow>
            </TableHead>
            <TableBody>
              {items.map((r) => (
                <TableRow key={r.key}>
                  <TableCell>{r.label}</TableCell>
                  <TableCell align="right" sx={{ fontVariantNumeric: "tabular-nums" }}>{r.missing ? "not set up" : r.count}</TableCell>
                  <TableCell align="right" sx={{ fontVariantNumeric: "tabular-nums" }}>{r.withoutTenant ?? "—"}</TableCell>
                  <TableCell align="right">
                    {r.link && <Button size="small" component={Link} to={r.link}>Manage</Button>}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      </LoadState>
    </Box>
  );
}
