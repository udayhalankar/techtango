// Database name of a new custom application: "sampledb1234" gives the table cust_sampledb1234.
// Until the user types a name, it follows the name of the application.
import React, { useCallback, useEffect, useState } from "react";
import { InputAdornment, TextField } from "@mui/material";
import api from "../services/api";

const MAX_LENGTH = 40; // the same as in server/services/databaseName.js

/** What may stay in the field while the user types. */
export const typedName = (text) =>
  String(text || "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+/, "").replace(/^cust_/, "").slice(0, MAX_LENGTH);

export const databaseName = (text) => typedName(text).replace(/_+$/, "");

export function useDatabaseName(appName) {
  const [typed, setTyped] = useState(null);
  const [check, setCheck] = useState({});
  const value = typed ?? databaseName(appName);
  const name = databaseName(value);

  useEffect(() => {
    if (!name) return undefined;
    let current = true;
    const timer = setTimeout(() => {
      api.get("/aiappbuilder/database-name", { params: { name } })
        .then(({ data }) => { if (current) setCheck({ name, message: data.available ? "" : data.message }); })
        .catch(() => {}); // the server checks again when the application is created
    }, 350);
    return () => { current = false; clearTimeout(timer); };
  }, [name]);

  const reset = useCallback(() => setTyped(null), []);
  const message = name && check.name === name ? check.message : "";
  return { value, name, message, ok: Boolean(name) && !message, setValue: (text) => setTyped(typedName(text)), reset };
}

/** db: the result of useDatabaseName(). note: for applications that can have several tables. */
export default function DatabaseNameField({ db, note = "", ...props }) {
  return (
    <TextField
      label="Database name"
      size="small"
      fullWidth
      required
      value={db.value}
      onChange={(e) => db.setValue(e.target.value)}
      error={Boolean(db.message)}
      helperText={db.message || (db.name ? `Table: cust_${db.name}${note}` : "Letters a-z, numbers and underscores.")}
      inputProps={{ spellCheck: false, autoComplete: "off" }}
      {...props}
      InputProps={{ startAdornment: <InputAdornment position="start">cust_</InputAdornment> }}
    />
  );
}
