// Asks AI for the tables of an application without data (mode "tables"),
// or to connect its screens to the tables (mode "connect"). Nothing is sent before the administrator confirms.
import React, { useState } from "react";
import { Alert, Box, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, LinearProgress, MenuItem, TextField, Typography } from "@mui/material";
import api from "../../../services/api";
import { SHELL_UI } from "../../../shell/ui";
import { errorText } from "./TableData";

export default function AiTablesDialog({ app, mode, design, onClose, onDone }) {
  const connect = mode === "connect";
  const [provider, setProvider] = useState(app.aiServices[0].provider);
  const service = app.aiServices.find((s) => s.provider === provider).name;
  const [description, setDescription] = useState("");
  const [samples, setSamples] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { data } = await api.post(`/appbackendbuilder/apps/${app.id}/${connect ? "connect" : "propose"}`, { design, description, provider, samples, confirmed }, { timeout: 0 });
      onDone(data);
    } catch (err) {
      setError(errorText(err, connect ? "The screens could not be connected." : "The AI could not propose tables."));
      setBusy(false);
    }
  };

  return (
    <Dialog open onClose={busy ? undefined : onClose} fullWidth maxWidth="sm">
      <form onSubmit={submit}>
        <DialogTitle>{connect ? "Connect the screens with AI" : "Propose tables with AI"}</DialogTitle>
        <DialogContent>
          <Typography sx={{ fontSize: 14, mb: 2 }}>
            {connect
              ? `AI changes the code of ${app.name} so that its screens use your ${design.tables.filter((t) => t.include).length} tables. The result is scanned again, and you can try it before you build. The original is kept, and you can go back to it.${app.connected ? " It starts from the original: changes made with Enhance with AI are lost." : ""}`
              : `AI reads the screens, lists and buttons of ${app.name} and proposes the tables and fields. You check the proposal. No table is created before you click Build.`}
          </Typography>
          <TextField label={connect ? "Anything special? (optional)" : "What is the application for? (optional)"}
            placeholder={connect ? "For example: the button Check-in sets the status to In-house." : "For example: a hotel with 50 rooms. We also need laundry orders and a list of suppliers."}
            fullWidth multiline minRows={3} disabled={busy} value={description} onChange={(e) => setDescription(e.target.value)} inputProps={{ maxLength: 3000 }} InputLabelProps={{ shrink: true }} />
          {connect && (
            <FormControlLabel sx={{ mt: 1.5, alignItems: "flex-start" }} control={<Checkbox checked={samples} disabled={busy} onChange={(e) => setSamples(e.target.checked)} />}
              label={(
                <Box sx={{ pt: 1 }}>
                  <Typography sx={{ fontSize: 14 }}>Save the examples of the design as first records</Typography>
                  <Typography sx={{ fontSize: 13, color: SHELL_UI.muted }}>Without this, the application starts empty and shows only what is entered.</Typography>
                </Box>
              )} />
          )}
          {app.aiServices.length > 1 && (
            <TextField select label="AI service" size="small" fullWidth disabled={busy} value={provider} onChange={(e) => { setProvider(e.target.value); setConfirmed(false); }} sx={{ mt: 2 }}>
              {app.aiServices.map((s) => <MenuItem key={s.provider} value={s.provider}>{s.name}</MenuItem>)}
            </TextField>
          )}
          <Box sx={{ mt: 2, p: 1.5, border: `1px solid ${SHELL_UI.border}`, borderRadius: SHELL_UI.radius }}>
            <Typography sx={{ fontSize: 13.5 }}>
              The text of the pages and scripts is sent to <b>{service}</b>, a service outside AUGMIS. Passwords, keys, email addresses and phone numbers are masked as far as we recognise them.
              Names and figures written in the pages are sent. Records saved in AUGMIS are not sent.
            </Typography>
            <FormControlLabel sx={{ mt: 0.5 }} control={<Checkbox checked={confirmed} disabled={busy} onChange={(e) => setConfirmed(e.target.checked)} />}
              label={<Typography sx={{ fontSize: 13.5 }}>I may send this application to {service}</Typography>} />
          </Box>
          {busy && <Box sx={{ mt: 2 }}><LinearProgress aria-label="The AI is working" /><Typography role="status" sx={{ mt: 1, fontSize: 13, color: SHELL_UI.muted }}>The AI is reading the application. This can take a minute.</Typography></Box>}
          {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="submit" variant="contained" disabled={busy || !confirmed}>{connect ? "Connect the screens" : "Propose tables"}</Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
