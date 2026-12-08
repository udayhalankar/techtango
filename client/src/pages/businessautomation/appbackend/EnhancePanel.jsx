// Conversation with AI beside the running application. Only its creator sees it (checked by the server).
// A change is first a proposal: the creator looks at it in the preview, then applies or discards it.
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Box, Button, Checkbox, CircularProgress, FormControlLabel, IconButton, MenuItem, TextField, Tooltip, Typography } from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import SendRoundedIcon from "@mui/icons-material/SendRounded";
import api from "../../../services/api";
import { SHELL_UI } from "../../../shell/ui";
import { errorText } from "./TableData";

const EXAMPLES = ["Add a field for the phone number", "Show only open records on the first screen", "Add a button that prints the list"];

/**
 * previewing: the preview is shown now. problem: error text from the preview.
 * onPreview(version or 0). onBeforeApply(): saves open input, false if it cannot. onLive(text): another version runs now
 */
export default function EnhancePanel({ slug, name, previewing, problem, onPreview, onBeforeApply, onLive, onClose }) {
  const url = `/appbackendbuilder/enhance/${encodeURIComponent(slug)}`;
  const [talk, setTalk] = useState(null);
  const [error, setError] = useState("");
  const [text, setText] = useState("");
  const [provider, setProvider] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const end = useRef(null);
  const shown = useRef(0); // version that was opened by itself
  const open = useRef(onPreview);
  open.current = onPreview;

  const show = useCallback((data) => {
    setTalk(data);
    setProvider((p) => p || (data.services.find((s) => s.allowed) || data.services[0])?.provider || "");
    const version = data.proposal?.version || 0;
    if (version !== shown.current && !data.working) { shown.current = version; open.current(version); }
  }, []);
  useEffect(() => {
    let alive = true;
    api.get(url).then(({ data }) => { if (alive) show(data); }).catch((e) => { if (alive) setError(errorText(e, "The conversation could not be loaded.")); });
    return () => { alive = false; open.current(0); };
  }, [url, show]);

  const working = Boolean(talk?.working);
  useEffect(() => {
    if (!working) return undefined;
    const timer = setInterval(() => { api.get(url).then(({ data }) => show(data)).catch(() => {}); }, 3000);
    return () => clearInterval(timer);
  }, [working, url, show]);
  const count = talk?.messages.length || 0;
  useEffect(() => { end.current?.scrollIntoView?.({ block: "nearest" }); }, [count, working]);

  const service = talk?.services.find((s) => s.provider === provider);
  const act = async (work, done) => {
    setBusy(true);
    setError("");
    try {
      const { data } = await work();
      show(data);
      done?.();
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };
  const send = (value) => {
    if (!value.trim() || working || busy || !service || (!service.allowed && !confirmed)) return;
    act(() => api.post(`${url}/messages`, { text: value, provider, confirmed }), () => setText(""));
  };
  const apply = async () => {
    if (await onBeforeApply()) act(() => api.post(`${url}/apply`), () => onLive("The change is live. Users see it when they open the application again."));
  };
  const last = talk?.messages[count - 1];
  const unanswered = !working && (last?.role === "user" || last?.role === "error") ? talk.messages.filter((m) => m.role === "user").pop()?.text : "";
  const ready = service && (service.allowed || confirmed);

  return (
    <Box component="section" aria-label="AI conversation" sx={{ width: { xs: "100%", md: 380 }, flexShrink: 0, height: { xs: "60%", md: "100%" }, display: "flex", flexDirection: "column", bgcolor: "#fff", borderRight: `1px solid ${SHELL_UI.border}`, boxSizing: "border-box" }}>
      <Box sx={{ display: "flex", alignItems: "flex-start", px: 2, py: 1.25, borderBottom: `1px solid ${SHELL_UI.border}` }}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography component="h2" sx={{ fontSize: 15, fontWeight: 600, color: SHELL_UI.text }}>Enhance with AI</Typography>
          <Typography sx={{ fontSize: 12.5, color: SHELL_UI.muted }}>Only you, the creator, can use this.</Typography>
        </Box>
        <Tooltip title="Close"><IconButton size="small" aria-label="Close the conversation" onClick={onClose}><CloseIcon fontSize="small" /></IconButton></Tooltip>
      </Box>

      <Box role="log" aria-live="polite" sx={{ flex: 1, overflow: "auto", p: 2, display: "flex", flexDirection: "column", gap: 1.25 }}>
        {!talk && !error && <CircularProgress size={22} sx={{ alignSelf: "center", mt: 4 }} />}
        {talk && !count && !talk.obstacle && (
          <Box>
            <Typography sx={{ fontSize: 14 }}>Describe what you want to change in {name}. You see the result before your users do.</Typography>
            <Box sx={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 0.75, mt: 1.5 }}>
              {EXAMPLES.map((x) => <Button key={x} size="small" variant="outlined" onClick={() => setText(x)} sx={{ textTransform: "none", textAlign: "left" }}>{x}</Button>)}
            </Box>
          </Box>
        )}
        {talk?.messages.filter((m) => m !== last || m.role !== "error").map((m, i) => (m.role === "note" || m.role === "error" ? (
          <Typography key={`${m.at}${i}`} sx={{ fontSize: 12.5, color: SHELL_UI.muted, textAlign: "center", px: 2, overflowWrap: "anywhere" }}>{m.text}</Typography>
        ) : (
          <Box key={`${m.at}${i}`} sx={{ alignSelf: m.role === "user" ? "flex-end" : "flex-start", maxWidth: "90%", px: 1.5, py: 1, borderRadius: "10px", fontSize: 14, lineHeight: 1.5, whiteSpace: "pre-wrap", overflowWrap: "anywhere",
            ...(m.role === "user" ? { bgcolor: "primary.main", color: "primary.contrastText" } : { bgcolor: "#eef3f8", color: SHELL_UI.text }) }}>{m.text}</Box>
        )))}
        {working && (
          <Box role="status" sx={{ display: "flex", alignItems: "center", gap: 1, color: SHELL_UI.muted, fontSize: 13 }}>
            <CircularProgress size={16} /> The AI is working. This can take a few minutes.
          </Box>
        )}
        {unanswered && <Alert severity="warning" sx={{ fontSize: 13 }} action={<Button size="small" disabled={!ready || busy} onClick={() => send(unanswered)}>Send again</Button>}>{last.role === "error" ? last.text : "This message was not answered."}</Alert>}
        <div ref={end} />
      </Box>

      <Box sx={{ p: 2, pt: 1.5, borderTop: `1px solid ${SHELL_UI.border}`, display: "flex", flexDirection: "column", gap: 1.25, maxHeight: "65%", overflow: "auto" }}>
        {error && <Alert severity="error" onClose={() => setError("")}>{error}</Alert>}
        {talk?.obstacle && <Alert severity="info">{talk.obstacle}</Alert>}
        {problem && previewing && !working && (
          <Alert severity="warning" action={<Button size="small" disabled={!ready || busy} onClick={() => send(`The preview reports this error. Please correct it: ${problem}`)}>Let AI fix it</Button>}>
            The preview has an error.
          </Alert>
        )}
        {talk?.proposal && !working && (
          <Box sx={{ border: `1px solid ${SHELL_UI.border}`, borderRadius: SHELL_UI.radius, p: 1.5 }}>
            <Typography sx={{ fontSize: 13.5, fontWeight: 600 }}>{talk.proposal.titles.length === 1 ? "1 change is" : `${talk.proposal.titles.length} changes are`} waiting for you</Typography>
            <Typography sx={{ fontSize: 13, color: SHELL_UI.muted, mb: 1 }}>{talk.proposal.titles.join("; ")}</Typography>
            <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
              <Button size="small" variant="contained" disabled={busy} onClick={apply}>Apply</Button>
              <Button size="small" variant="outlined" onClick={() => onPreview(previewing ? 0 : talk.proposal.version)}>{previewing ? "Show current version" : "Show preview"}</Button>
              <Button size="small" color="error" disabled={busy} onClick={() => act(() => api.post(`${url}/discard`))}>Discard</Button>
            </Box>
          </Box>
        )}
        {talk && !talk.proposal && talk.undo && !working && (
          <Button size="small" disabled={busy} title={talk.undo} sx={{ alignSelf: "flex-start", textTransform: "none" }}
            onClick={async () => { if (await onBeforeApply()) act(() => api.post(`${url}/undo`), () => onLive("The last change was undone. Your records are kept.")); }}>Undo the last change</Button>
        )}
        {talk && !talk.obstacle && (
          <Box component="form" onSubmit={(e) => { e.preventDefault(); send(text); }} sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
            {talk.services.length > 1 && (
              <TextField select size="small" label="AI service" value={provider} disabled={working} onChange={(e) => { setProvider(e.target.value); setConfirmed(false); }}>
                {talk.services.map((s) => <MenuItem key={s.provider} value={s.provider}>{s.name}</MenuItem>)}
              </TextField>
            )}
            {service && !service.allowed && (
              <Box sx={{ fontSize: 12.5, color: SHELL_UI.text }}>
                Your messages and the code of this application, with names and figures written in it, are sent to <b>{service.name}</b>, a service outside AUGMIS. Saved records are not sent.
                <FormControlLabel control={<Checkbox size="small" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />}
                  label={<Typography sx={{ fontSize: 13 }}>I may send this application to {service.name}</Typography>} />
              </Box>
            )}
            <Box sx={{ display: "flex", gap: 1, alignItems: "flex-end" }}>
              <TextField fullWidth multiline minRows={2} maxRows={7} size="small" placeholder="What do you want to change?" value={text} disabled={working} onChange={(e) => setText(e.target.value)}
                inputProps={{ maxLength: 4000, "aria-label": "What do you want to change?" }}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(text); } }} />
              <IconButton type="submit" color="primary" aria-label="Send" disabled={!text.trim() || working || busy || !ready}><SendRoundedIcon /></IconButton>
            </Box>
          </Box>
        )}
      </Box>
    </Box>
  );
}
