// Asks what "remove" means: hide the application and keep everything, or delete it with its data.
import React, { useEffect, useState } from "react";
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, Radio, RadioGroup, TextField, Typography } from "@mui/material";
import api from "../../../services/api";
import { SHELL_UI } from "../../../shell/ui";
import { errorText } from "./TableData";

const Choice = ({ value, title, text }) => (
  <FormControlLabel value={value} control={<Radio />} sx={{ alignItems: "flex-start", mr: 0, mb: 1.5 }}
    label={(
      <Box sx={{ pt: 1 }}>
        <Typography sx={{ fontWeight: 600, fontSize: 14.5 }}>{title}</Typography>
        <Typography sx={{ fontSize: 13, color: SHELL_UI.muted }}>{text}</Typography>
      </Box>
    )} />
);

/** app: { id, name, status, hidden }. onDone gets the text for the user. */
export default function RemoveAppDialog({ app, onClose, onDone }) {
  const [choice, setChoice] = useState(app.hidden ? "show" : "hide");
  const [typed, setTyped] = useState("");
  const [records, setRecords] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const url = `/appbackendbuilder/apps/${app.id}`;

  useEffect(() => {
    let current = true;
    api.get(url).then(({ data }) => { if (current) setRecords(Object.values(data.records).reduce((a, b) => a + b, 0)); }).catch(() => {});
    return () => { current = false; };
  }, [url]);

  const remove = choice === "delete";
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (remove) await api.delete(url, { params: { confirm: typed.trim() } });
      else await api.post(`${url}/${choice}`);
      onDone(remove ? `${app.name} and its data were deleted.` : choice === "hide" ? `${app.name} is hidden. Its data is kept.` : `${app.name} is visible again.`);
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };

  return (
    <Dialog open onClose={busy ? undefined : onClose} fullWidth maxWidth="sm">
      <form onSubmit={submit}>
        <DialogTitle>{app.hidden ? `${app.name} is hidden` : `Remove ${app.name}?`}</DialogTitle>
        <DialogContent>
          <RadioGroup value={choice} onChange={(e) => setChoice(e.target.value)} aria-label="What to do with the application">
            {app.hidden
              ? <Choice value="show" title="Show the application again" text={app.status === "published" ? "It is published again, with all its data." : "It is back in this list, with all its data."} />
              : <Choice value="hide" title="Hide the application" text="Nobody can open it and it is no longer under Custom Applications. All data is kept, and you can show it again at any time." />}
            <Choice value="delete" title="Delete the application and all its data"
              text={`The application, its files, its tables${records === null ? " and all records" : ` and ${records.toLocaleString()} record${records === 1 ? "" : "s"}`} are deleted. This cannot be undone.`} />
          </RadioGroup>
          {remove && (
            <TextField label="Type the application name to confirm" placeholder={app.name} fullWidth size="small" autoFocus autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} sx={{ mt: 1 }} />
          )}
          {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="submit" variant="contained" color={remove ? "error" : "primary"} disabled={busy || (remove && typed.trim() !== app.name.trim())}>
            {remove ? "Delete everything" : choice === "hide" ? "Hide" : "Show again"}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
