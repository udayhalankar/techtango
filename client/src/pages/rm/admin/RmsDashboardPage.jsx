// src/pages/rm/admin/RmsDashboardPage.jsx
import React from "react";
import { Box, Table, TableBody, TableCell, TableHead, TableRow } from "@mui/material";
import { BarList, LoadState, PageHeader, SectionCard, StatTile, fmtDate, pretty, useRmsAdmin } from "./parts";

export default function RmsDashboardPage() {
  const { data, loading, error } = useRmsAdmin("dashboard");
  return (
    <Box>
      <PageHeader title="RMS Dashboard" subtitle="Requests, assignments and stored records at a glance" />
      <LoadState loading={loading} error={error}>
        {data && (
          <>
            <Box sx={{ display: "flex", gap: 2, flexWrap: "wrap", mb: 2 }}>
              <StatTile label="Open requests" value={data.requests.open} hint={`${data.requests.total} in total`} />
              <StatTile label="New in last 30 days" value={data.requests.last30} />
              <StatTile label="Files" value={data.totals.files} />
              <StatTile label="Bins / boxes" value={data.totals.bins} />
            </Box>
            <Box sx={{ display: "flex", gap: 2, flexWrap: "wrap", mb: 2 }}>
              <SectionCard title="Requests by status"><BarList rows={data.requestsByStatus} /></SectionCard>
              <SectionCard title="Requests by type"><BarList rows={data.requestsByType} /></SectionCard>
            </Box>
            <Box sx={{ display: "flex", gap: 2, flexWrap: "wrap", mb: 2 }}>
              <SectionCard title="Assignments by status"><BarList rows={data.assignmentsByStatus} /></SectionCard>
              <SectionCard title="Files by status"><BarList rows={data.filesByStatus} /></SectionCard>
            </Box>
            <SectionCard title="Latest requests">
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell sx={{ fontWeight: 700 }}>#</TableCell>
                    <TableCell sx={{ fontWeight: 700 }}>Type</TableCell>
                    <TableCell sx={{ fontWeight: 700 }}>Status</TableCell>
                    <TableCell sx={{ fontWeight: 700 }}>Created</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {data.recentRequests.map((r) => (
                    <TableRow key={r.request_id}>
                      <TableCell>{r.request_id}</TableCell>
                      <TableCell>{r.request_type}</TableCell>
                      <TableCell>{pretty(r.request_status)}</TableCell>
                      <TableCell>{fmtDate(r.date_created)}</TableCell>
                    </TableRow>
                  ))}
                  {!data.recentRequests.length && (
                    <TableRow><TableCell colSpan={4}>No requests yet</TableCell></TableRow>
                  )}
                </TableBody>
              </Table>
            </SectionCard>
          </>
        )}
      </LoadState>
    </Box>
  );
}
