// An uploaded application with a memory that is thrown away: nothing that is entered is saved.
import React, { useEffect, useRef, useState } from "react";
import { Alert, Box, CircularProgress } from "@mui/material";
import api from "../../../services/api";
import SandboxFrame from "./SandboxFrame";
import { errorText } from "./TableData";

/**
 * url: gives { entry, pages, assets, csp, viewer }. storage: saved values to start with.
 * onStorage(values): after every change. onProblem(text): the application reported an error.
 */
export default function TrialFrame({ url, title, storage, onStorage, onProblem }) {
  const [app, setApp] = useState(null);
  const [error, setError] = useState("");
  const [start, setStart] = useState(null);
  const memory = useRef({ storage: { ...storage }, session: {}, page: "", hash: "" });
  const mount = () => setStart((s) => ({ no: (s?.no || 0) + 1, page: memory.current.page, hash: memory.current.hash, storage: { ...memory.current.storage }, session: { ...memory.current.session }, forms: [] }));

  useEffect(() => {
    let alive = true;
    api.get(url)
      .then(({ data }) => { if (alive) { memory.current.page = data.entry; setApp(data); mount(); } })
      .catch((e) => { if (alive) setError(errorText(e, "The application could not be opened.")); });
    return () => { alive = false; };
  }, [url]);

  const onMessage = (m) => {
    const put = (target) => { if (m.value === null) delete target[m.key]; else target[String(m.key)] = String(m.value); };
    if (m.type === "set") { put(memory.current.storage); onStorage?.(memory.current.storage); }
    if (m.type === "session") put(memory.current.session);
    if (m.type === "hash") memory.current.hash = String(m.hash || "");
    if (m.type === "page" && Object.prototype.hasOwnProperty.call(app.pages, m.page)) { memory.current.page = m.page; memory.current.hash = String(m.hash || ""); mount(); }
    if (m.type === "reload") mount();
    if (m.type === "lost") { memory.current.hash = ""; mount(); }
    if (m.type === "problem" || m.type === "notice") onProblem?.(String(m.text).slice(0, 500), m.type);
  };
  if (error) return <Alert severity="error" sx={{ m: 2 }}>{error}</Alert>;
  return start ? <SandboxFrame key={start.no} app={app} start={start} onMessage={onMessage} title={title} />
    : <Box sx={{ p: 6, textAlign: "center" }}><CircularProgress size={28} /></Box>;
}
