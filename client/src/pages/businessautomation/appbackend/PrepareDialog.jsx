// What an application needs so that its tables are found and its screens work, with a text
// for the developer or the AI tool that makes it.
import React, { useState } from "react";
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from "@mui/material";
import { SHELL_UI } from "../../../shell/ui";

export const REQUIREMENTS = `Make this a working application, not only a design, and follow these rules.

1. Deliver one index.html with its CSS and JavaScript inside, or a ZIP with index.html and the finished files. For React, Vue or similar: the built version (folder dist or build) with relative paths.
2. No server of its own, no calls to /api, no database, no sign-in page. The platform provides the sign-in and the database.
3. No files from the internet: put libraries, fonts and images into the files.
4. Save all data in localStorage as JSON. Use one fixed key for each list, for example localStorage.setItem("reservations", JSON.stringify(reservations)). Each list is an array of objects.
5. Every object has a unique "id" that never changes, and the same property names in every record. Dates as "2026-12-31", numbers as numbers without currency.
6. Read every list from localStorage when the application starts. Only if a key does not exist yet, start with 3 to 5 sample records and save them.
7. Every list has working Add, Edit and Delete with a form. Every save writes to localStorage at once and draws the screen again.
8. Fields with fixed values (status, type, priority) use a <select> with all values.
9. Calculate totals, counters and charts from the saved records, not from fixed numbers.
10. Show the signed-in user with window.AUGMIS?.user.name and the organisation with window.AUGMIS?.tenant.name.`;

export default function PrepareDialog({ onClose }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(REQUIREMENTS); setCopied(true); } catch { setCopied(false); }
  };
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="md">
      <DialogTitle>What does an application need to work well here?</DialogTitle>
      <DialogContent>
        <Typography sx={{ fontSize: 14.5, mb: 1.5 }}>
          The application must save its own records in the browser (localStorage). Then we find the tables, and its screens and forms work with the database at once.
        </Typography>
        <Typography sx={{ fontSize: 14.5, mb: 1.5 }}>
          A design that only shows examples can be uploaded too. AI then proposes the tables and connects the screens.
        </Typography>
        <Typography sx={{ fontSize: 14.5, fontWeight: 600, mb: 1 }}>Give this text to your developer or to the AI tool that makes the application:</Typography>
        <Box component="pre" tabIndex={0} sx={{ m: 0, p: 2, border: `1px solid ${SHELL_UI.border}`, borderRadius: SHELL_UI.radius, bgcolor: "#f8fafc", fontFamily: "inherit", fontSize: 13.5, lineHeight: 1.55, whiteSpace: "pre-wrap" }}>{REQUIREMENTS}</Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={copy}>{copied ? "Copied" : "Copy the text"}</Button>
        <Button variant="contained" onClick={onClose}>Close</Button>
      </DialogActions>
    </Dialog>
  );
}
