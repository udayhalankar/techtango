// src/pages/NotFound.jsx
import React from "react";
import { Link, useLocation } from "react-router-dom";

export default function NotFound() {
  const { pathname } = useLocation();
  return (
    <div style={{ padding: "64px 24px", textAlign: "center" }}>
      <h1 style={{ fontSize: 28, marginBottom: 8 }}>Page not found</h1>
      <p style={{ color: "#666", marginBottom: 24 }}>
        There is no page at <code>{pathname}</code>.
      </p>
      <Link to="/home">Go to the home page</Link>
    </div>
  );
}
