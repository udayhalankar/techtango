// Runs an uploaded application in isolation.
//
// Two nested frames, both without "allow-same-origin": the code gets its own empty
// origin and cannot see the platform, the sign-in or other applications. The inner
// frame holds the application. The outer one is ours; its content rules also stop
// the application from sending data out by moving the inner frame to another address.
import React, { useEffect, useMemo, useRef } from "react";
import { markSessionActivity } from "../../../auth/sessionManager";

const SANDBOX = "allow-scripts allow-forms allow-modals allow-downloads";
const BOOT_MARK = "<!--AUGMIS-BOOT-->";
const json = (v) => JSON.stringify(v).replace(/</g, "\\u003c");

export function buildFrame({ app, page, hash, storage, session, forms }) {
  const boot = { page, hash, storage, session, forms, viewer: app.viewer, pages: Object.keys(app.pages), assets: app.assets };
  const inner = (app.pages[page] || "").replace(BOOT_MARK, () => `<script>window.__AUGMIS_BOOT__=${json(boot)}</script>`);
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${app.csp}">
<style>html,body{margin:0;height:100%;overflow:hidden}iframe{border:0;width:100%;height:100%;display:block}</style></head><body><script>
(function(){var f=document.createElement("iframe");f.setAttribute("sandbox","${SANDBOX}");f.title="Application";f.srcdoc=${json(inner)};
var ready=false;f.onload=function(){setTimeout(function(){if(!ready)parent.postMessage({augmis:1,type:"lost"},"*");ready=false;},800);};
window.addEventListener("message",function(e){
if(e.source===f.contentWindow){if(e.data&&e.data.type==="ready")ready=true;parent.postMessage(e.data,"*");}
else if(e.source===parent)f.contentWindow.postMessage(e.data,"*");});
document.body.appendChild(f);})();
</script></body></html>`;
}

/**
 * app: { pages, assets, csp, viewer } from the server.
 * start: { page, hash, storage, session, forms }; give the component a new key to load again.
 * onMessage(message, reply)
 */
export default function SandboxFrame({ app, start, onMessage, title }) {
  const ref = useRef(null);
  const handler = useRef(onMessage);
  handler.current = onMessage;
  // Built once per key: the frame must not load again when the page around it changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const html = useMemo(() => buildFrame({ app, ...start }), []);

  useEffect(() => {
    let loads = 0;
    const begin = Date.now();
    const listen = (e) => {
      const frame = ref.current?.contentWindow;
      if (!frame || e.source !== frame || e.data?.augmis !== 1) return;
      if (e.data.type === "activity") markSessionActivity();
      // An application that leaves its pages right at the start would do so again: do not repeat it.
      if (e.data.type === "lost" && Date.now() - begin < 4000) { handler.current({ type: "notice", text: "The application opened a page that is not part of it." }); return; }
      if (e.data.type === "ready") {
        loads += 1;
        // The frame loaded itself again, with the data from the start: give it the current data.
        if (loads > 1) { handler.current({ type: "reload" }); return; }
      }
      handler.current(e.data, (message) => frame.postMessage({ augmis: 1, ...message }, "*"));
    };
    window.addEventListener("message", listen);
    return () => window.removeEventListener("message", listen);
  }, []);

  return <iframe ref={ref} title={title} sandbox={SANDBOX} srcDoc={html} style={{ border: 0, width: "100%", height: "100%", display: "block", background: "#fff" }} />;
}
