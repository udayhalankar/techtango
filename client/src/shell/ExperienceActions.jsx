// client/src/shell/ExperienceActions.jsx
// View / Save / Publish for an Experience Builder page (/experiencebuilder?page=…).
// Sends the same window events as the classic Navbar, which the builder listens for.
import React from "react";
import { useLocation } from "react-router-dom";
import { Button, Stack } from "@mui/material";

export function useExperiencePage() {
  const location = useLocation();
  if (location.pathname.toLowerCase() !== "/experiencebuilder") return null;
  const pageId = new URLSearchParams(location.search || "").get("page");
  return pageId || null;
}

export default function ExperienceActions() {
  const location = useLocation();
  const pageId = useExperiencePage();
  if (!pageId) return null;

  const view = () => {
    window.dispatchEvent(new CustomEvent("experiencebuilder:prepare-preview", { detail: { pageId } }));
    const url = `${window.location.origin}${location.pathname}?page=${encodeURIComponent(pageId)}&preview=1`;
    window.open(url, "_blank", "noopener,noreferrer");
  };
  const save = () => window.dispatchEvent(new CustomEvent("experiencebuilder:save-page"));
  const publish = () => window.dispatchEvent(new CustomEvent("experiencebuilder:publish-page"));

  return (
    <Stack direction="row" spacing={1} aria-label="Experience page actions">
      <Button size="small" variant="outlined" onClick={view}>View page</Button>
      <Button size="small" variant="outlined" onClick={save}>Save</Button>
      <Button size="small" variant="contained" disableElevation onClick={publish}>Publish page</Button>
    </Stack>
  );
}
