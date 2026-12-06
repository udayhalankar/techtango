// src/pages/rm/admin/BillingPage.jsx
import React from "react";
import {
  Box, Card, Chip, FormControlLabel, Switch, Table, TableBody, TableCell, TableHead, TableRow,
} from "@mui/material";
import { LoadState, PageHeader, StatTile, fmtDate, fmtMoney, useRmsAdmin } from "./parts";

export default function BillingPage() {
  const { data, loading, error } = useRmsAdmin("billing");
  const [activeOnly, setActiveOnly] = React.useState(true);
  const items = (data?.items || []).filter((r) => !activeOnly || r.billable);

  return (
    <Box>
      <PageHeader
        title="Billing"
        subtitle="Module subscriptions and their list prices"
        actions={
          <FormControlLabel
            control={<Switch checked={activeOnly} onChange={(e) => setActiveOnly(e.target.checked)} />}
            label="Active only"
          />
        }
      />
      <LoadState loading={loading} error={error}>
        {data && (
          <>
            <Box sx={{ display: "flex", gap: 2, flexWrap: "wrap", mb: 2 }}>
              <StatTile label="Active subscriptions" value={data.summary.active} />
              <StatTile label="Monthly total (list price)" value={fmtMoney(data.summary.monthlyTotal)} />
              <StatTile label="Ending in 30 days" value={data.summary.expiringSoon} />
              <StatTile label="Inactive / expired" value={data.summary.inactive} />
            </Box>
            <Card variant="outlined">
              <Table size="small">
                <TableHead>
                  <TableRow>
                    {["Tenant", "Module", "Subscriber", "Status", "Start", "End", "Price"].map((h) => (
                      <TableCell key={h} sx={{ fontWeight: 700 }} align={h === "Price" ? "right" : "left"}>{h}</TableCell>
                    ))}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {items.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell>{r.tenantname || (r.tenant_id ? `#${r.tenant_id}` : "—")}</TableCell>
                      <TableCell>{r.module || `#${r.module_id}`}</TableCell>
                      <TableCell>{r.user_email || ""}</TableCell>
                      <TableCell>
                        <Chip size="small" variant="outlined" label={r.billable ? "Active" : (r.status || "Inactive")} />
                      </TableCell>
                      <TableCell>{fmtDate(r.start_date)}</TableCell>
                      <TableCell>{fmtDate(r.end_date)}</TableCell>
                      <TableCell align="right" sx={{ fontVariantNumeric: "tabular-nums" }}>{fmtMoney(r.price)}</TableCell>
                    </TableRow>
                  ))}
                  {!items.length && <TableRow><TableCell colSpan={7}>No subscriptions</TableCell></TableRow>}
                </TableBody>
              </Table>
            </Card>
            <Box sx={{ mt: 1, color: "#666", fontSize: 13 }}>
              Prices are the list prices in the modules table. Invoicing and payments are not part of this page.
            </Box>
          </>
        )}
      </LoadState>
    </Box>
  );
}
