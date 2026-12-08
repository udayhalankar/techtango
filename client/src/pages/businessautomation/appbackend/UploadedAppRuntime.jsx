// A published (or ready) uploaded application with its data.
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Snackbar, Tooltip, Typography } from "@mui/material";
import ArrowBackRoundedIcon from "@mui/icons-material/ArrowBackRounded";
import AutoAwesomeIcon from "@mui/icons-material/AutoAwesome";
import CloudDoneOutlinedIcon from "@mui/icons-material/CloudDoneOutlined";
import FullscreenIcon from "@mui/icons-material/Fullscreen";
import FullscreenExitIcon from "@mui/icons-material/FullscreenExit";
import api from "../../../services/api";
import { SegmentedTabs, SHELL_UI } from "../../../shell/ui";
import { AppWindowBar, useAppWindow } from "../../../shell/AppWindow";
import EnhancePanel from "./EnhancePanel";
import SandboxFrame from "./SandboxFrame";
import TableData, { errorText } from "./TableData";
import TrialFrame from "./TrialFrame";
import { createSync } from "./storageSync";

export default function UploadedAppRuntime({ slug, onBack, backLabel = "Custom Applications" }) {
  const inWindow = Boolean(useAppWindow()); // its own browser tab: the bar of the window holds the buttons
  const base = `/appbackendbuilder/run/${encodeURIComponent(slug)}`;
  const [app, setApp] = useState(null);
  const [error, setError] = useState("");
  const [start, setStart] = useState(null); // { no, page, hash, storage, session, forms }
  const [view, setView] = useState("app");
  const [status, setStatus] = useState({ state: "saved" });
  const [stale, setStale] = useState(false);
  const [notice, setNotice] = useState(null);
  const [link, setLink] = useState("");
  const [full, setFull] = useState(false);
  const [enhance, setEnhance] = useState(false); // the conversation is open
  const [preview, setPreview] = useState(null); // { version, storage } of a change that is not applied yet
  const [problem, setProblem] = useState("");
  const [reloads, setReloads] = useState(0);
  const sync = useRef(null);
  const here = useRef({ page: "", hash: "", session: {} });
  const no = useRef(0);

  const mount = useCallback((info, storage) => {
    no.current += 1;
    setStart({
      no: no.current,
      page: here.current.page,
      hash: here.current.hash,
      storage,
      session: { ...here.current.session },
      forms: info.design.tables.filter((t) => t.source.type === "form" && t.source.page === here.current.page).map((t) => t.source.index),
    });
  }, []);

  // Latest data from the server, then the application starts again on the same screen.
  const refresh = useCallback(async (info) => {
    const { data } = await api.get(`${base}/state`);
    sync.current?.stop();
    sync.current = createSync({
      design: info.design,
      data,
      send: (ops) => api.post(`${base}/sync`, { ops }).then((r) => r.data),
      onStatus: setStatus,
      onConflict: (text) => setNotice({ severity: "warning", text: `${text} Refresh to see the latest data.` }),
      onStale: () => setStale(true),
    });
    setStale(false);
    mount(info, sync.current.storage());
  }, [base, mount]);

  useEffect(() => {
    let alive = true;
    setApp(null);
    setStart(null);
    setError("");
    (async () => {
      try {
        const { data } = await api.get(base);
        if (!alive) return;
        here.current = { page: data.entry, hash: "", session: {} };
        setApp(data);
        await refresh(data);
      } catch (e) { if (alive) setError(errorText(e, "The application could not be opened.")); }
    })();
    return () => {
      alive = false;
      const s = sync.current;
      sync.current = null;
      if (s) s.flush().then(() => s.stop()); // leaving the page: send what is still open
    };
  }, [base, refresh, reloads]);

  useEffect(() => {
    const warn = (e) => { if (sync.current?.pending()) { e.preventDefault(); e.returnValue = ""; } };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);
  useEffect(() => {
    if (!full) return undefined;
    const esc = (e) => { if (e.key === "Escape") setFull(false); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [full]);

  // Asked only while the user works, so that an open page does not keep the session alive.
  const checkRevision = () => api.get(`${base}/revision`).then(({ data }) => sync.current?.seen(data.revision)).catch(() => {});

  const refreshNow = async () => {
    const saved = (await sync.current?.flush()) ?? true;
    if (!saved) { setNotice({ severity: "error", text: "There are changes that could not be saved yet." }); return; }
    try { await refresh(app); } catch (e) { setNotice({ severity: "error", text: errorText(e) }); }
  };

  // Signing out, or another version starts: send what is still open first.
  const onLeave = useCallback(async () => {
    const saved = (await sync.current?.flush()) ?? true;
    if (!saved) setNotice({ severity: "error", text: "There are changes that could not be saved yet. Please try again." });
    return saved;
  }, []);

  // The preview starts with the current data. What is entered there is thrown away.
  const openPreview = (version) => {
    setProblem("");
    setPreview(version ? { version, storage: sync.current?.storage() || {} } : null);
    if (version) setView("app");
  };

  const onMessage = (m, reply) => {
    switch (m.type) {
      case "set":
        if (typeof m.key === "string" && m.key && (m.value === null || typeof m.value === "string")) sync.current?.set(m.key, m.value);
        break;
      case "session":
        if (m.value === null) delete here.current.session[m.key];
        else here.current.session[String(m.key)] = String(m.value);
        break;
      case "hash": here.current.hash = String(m.hash || "").slice(0, 2000); break;
      case "page":
        if (Object.prototype.hasOwnProperty.call(app.pages, m.page)) {
          here.current.page = m.page;
          here.current.hash = String(m.hash || "").slice(0, 2000);
          mount(app, sync.current.storage());
        }
        break;
      case "lost": // the application left its own pages
        here.current.hash = "";
        mount(app, sync.current.storage());
        setNotice({ severity: "info", text: "That page is not part of the application." });
        break;
      case "reload": mount(app, sync.current.storage()); break;
      case "open": if (/^(https?:|mailto:|tel:)/i.test(m.url)) setLink(String(m.url).slice(0, 2000)); break;
      case "notice": setNotice({ severity: "info", text: String(m.text).slice(0, 300) }); break;
      case "activity": checkRevision(); break;
      case "problem": console.warn("[application]", String(m.text)); break;
      case "form":
        api.post(`${base}/form`, { page: here.current.page, index: m.index, values: m.values })
          .then(({ data }) => { reply({ type: "form-saved", index: m.index }); setNotice({ severity: "success", text: `Saved in "${data.table}".` }); checkRevision(); })
          .catch((e) => setNotice({ severity: "error", text: errorText(e, "The form could not be saved.") }));
        break;
      default:
    }
  };

  if (error) {
    return (
      <Box sx={{ p: 4, maxWidth: 560, mx: "auto" }}>
        <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>
        <Button startIcon={<ArrowBackRoundedIcon />} onClick={onBack}>{backLabel}</Button>
      </Box>
    );
  }

  const tables = app?.design.tables || [];
  const controls = (
    <>
      {status.state === "error"
        ? <><Typography role="alert" sx={{ fontSize: 13, color: "#a52a1f" }}>{status.message}</Typography><Button size="small" onClick={() => sync.current?.flush()}>Try again</Button></>
        : (
          <Typography role="status" sx={{ fontSize: 12.5, color: SHELL_UI.muted, display: "flex", alignItems: "center", gap: 0.5 }}>
            {status.state === "saving" ? "Saving…" : <><CloudDoneOutlinedIcon sx={{ fontSize: 16 }} /> Saved</>}
          </Typography>
        )}
      {app?.app.canEnhance && <Button size="small" variant={enhance ? "contained" : "outlined"} aria-pressed={enhance} startIcon={<AutoAwesomeIcon />} onClick={() => setEnhance(!enhance)} sx={{ textTransform: "none" }}>Enhance with AI</Button>}
      {tables.length > 0 && (
        <SegmentedTabs tabs={[
          { key: "app", label: "Application", active: view === "app", onClick: () => { setView("app"); if (view !== "app" && stale) refreshNow(); } },
          { key: "data", label: "Data", active: view === "data", onClick: () => { sync.current?.flush(); setPreview(null); setView("data"); } },
        ]} />
      )}
    </>
  );
  const unpublished = app && app.app.status !== "published" && <Typography sx={{ fontSize: 12.5, color: "#8a4b00" }}>Not published: only administrators can see it</Typography>;
  return (
    <Box sx={{ display: "flex", flexDirection: "column", bgcolor: "#f5f6f7",
      ...(full ? { position: "fixed", inset: 0, zIndex: 1250 } : { height: "calc(100vh - var(--app-top-offset, 64px))", minHeight: 420 }) }}>
      {inWindow ? <AppWindowBar title={app?.app.name} onLeave={onLeave}>{unpublished}{controls}</AppWindowBar> : (
        <Box className={full ? undefined : "shell-gutter"} sx={{ display: "flex", alignItems: "center", gap: 1.5, px: 2, py: 0.75, minHeight: 34, bgcolor: "#fff", borderBottom: `1px solid ${SHELL_UI.border}`, flexWrap: "wrap" }}>
          <Button size="small" startIcon={<ArrowBackRoundedIcon />} onClick={onBack} sx={{ textTransform: "none" }}>{backLabel}</Button>
          <Typography component="h1" noWrap sx={{ fontSize: 15, fontWeight: 600, color: SHELL_UI.text }}>{app?.app.name}</Typography>
          {unpublished}
          <Box sx={{ flex: 1 }} />
          {controls}
          <Tooltip title={full ? "Leave full screen" : "Full screen"}>
            <IconButton size="small" aria-label={full ? "Leave full screen" : "Full screen"} onClick={() => setFull(!full)}>{full ? <FullscreenExitIcon /> : <FullscreenIcon />}</IconButton>
          </Tooltip>
        </Box>
      )}
      {stale && view === "app" && !preview && (
        <Alert severity="info" sx={{ borderRadius: 0, py: 0 }} action={<Button size="small" onClick={refreshNow}>Refresh</Button>}>
          Other users have changed data. Finish what you are typing, then refresh.
        </Alert>
      )}
      <Box sx={{ flex: 1, minHeight: 0, display: "flex", flexDirection: { xs: "column", md: "row" } }}>
      {enhance && (
        <EnhancePanel slug={slug} name={app?.app.name || "the application"} previewing={Boolean(preview)} problem={problem} onPreview={openPreview} onBeforeApply={onLeave} onClose={() => setEnhance(false)}
          onLive={(text) => { setPreview(null); setReloads((n) => n + 1); setNotice({ severity: "success", text }); }} />
      )}
      <Box sx={{ flex: 1, minHeight: 0, minWidth: 0, display: "flex", flexDirection: "column" }}>
      {preview && <Alert severity="info" sx={{ borderRadius: 0, py: 0 }}>Preview of your change, with the current data. Nothing that you enter here is saved.</Alert>}
      <Box sx={{ flex: 1, minHeight: 0, position: "relative" }}>
        {preview && (
          <Box sx={{ position: "absolute", inset: 0, zIndex: 1, bgcolor: "#f5f6f7" }}>
            <TrialFrame key={preview.version} url={`/appbackendbuilder/enhance/${encodeURIComponent(slug)}/preview`} title={`Preview of ${app?.app.name}`} storage={preview.storage} onProblem={(text, type) => { if (type === "problem") setProblem(text); }} />
          </Box>
        )}
        <Box sx={{ position: "absolute", inset: 0, display: view === "app" ? "block" : "none" }}>
          {start ? <SandboxFrame key={start.no} app={app} start={start} onMessage={onMessage} title={app.app.name} />
            : <Box sx={{ height: "100%", display: "grid", placeItems: "center" }}><CircularProgress size={28} /></Box>}
        </Box>
        {view === "data" && <TableData slug={slug} tables={tables} onChanged={() => setStale(true)} />}
      </Box>
      </Box>
      </Box>

      <Dialog open={Boolean(link)} onClose={() => setLink("")}>
        <DialogTitle>Open this link?</DialogTitle>
        <DialogContent>
          <Typography sx={{ mb: 1 }}>The application wants to open an address outside the platform:</Typography>
          <Typography sx={{ fontFamily: "ui-monospace, Consolas, monospace", fontSize: 13, overflowWrap: "anywhere" }}>{link}</Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setLink("")}>Cancel</Button>
          <Button variant="contained" component="a" href={link || undefined} target="_blank" rel="noopener noreferrer" onClick={() => setLink("")}>Open</Button>
        </DialogActions>
      </Dialog>
      <Snackbar open={Boolean(notice)} autoHideDuration={notice?.severity === "success" ? 3000 : 8000} onClose={(_e, why) => { if (why !== "clickaway") setNotice(null); }}>
        {notice ? <Alert severity={notice.severity} variant="filled" onClose={() => setNotice(null)}>{notice.text}</Alert> : undefined}
      </Snackbar>
    </Box>
  );
}
