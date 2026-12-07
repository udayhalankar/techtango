// server/routes/tableRows.js
const express = require("express");
const router = express.Router();
const pool = require('../db');
const { isWritableColumn, isWriteBlockedTable } = require('../security/tableGuard');
const { openTable } = require('../security/tenantTables');

const IDENT_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/;
const isIdent = (x) => IDENT_RE.test(String(x || ''));

function sqlIdent(name) { return name.replace(/"/g, '""'); }

// Rejects table names that are not plain identifiers or that generic routes may not write.
function rejectTable(rawTable, res) {
  if (!isIdent(rawTable)) {
    res.status(400).json({ error: 'Invalid table name' });
    return true;
  }
  if (isWriteBlockedTable(rawTable)) {
    res.status(403).json({ error: `Table "${rawTable}" cannot be edited here` });
    return true;
  }
  return false;
}

// Query column names + PostgreSQL data_type for a public table
async function getColumnTypes(table) {
  const q = `
    select column_name, data_type
    from information_schema.columns
    where table_schema = 'public' and table_name = $1
  `;
  const r = await pool.query(q, [table]);
  const map = new Map();
  for (const row of r.rows) {
    map.set(String(row.column_name).toLowerCase(), String(row.data_type).toLowerCase());
  }
  return map;
}

// Coerce values by DB type; turn "" into NULL for typed columns
function coerceByType(value, type) {
  // undefined → null, "" → NULL for typed columns
  if (value === undefined || value === "") return type ? null : "";

  if (!type) return value;

  // 👇 NEW: flatten JS arrays when DB column is scalar text/varchar
  if (Array.isArray(value) && (type === "text" || type.includes("char"))) {
    value = value[0] ?? null;   // take first selected option
    if (value === null) return null;
  }

  // integers
  if (type.includes("int")) {
    if (value === null) return null;
    const n = Number(value);
    return Number.isFinite(n) ? (Number.isInteger(n) ? n : Math.trunc(n)) : value;
  }

  // numeric/decimal/real/double
  if (type.includes("numeric") || type.includes("decimal") || type.includes("real") || type.includes("double")) {
    if (value === null) return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : value;
  }

  // boolean
  if (type === "boolean") {
    if (value === null) return null;
    if (typeof value === "boolean") return value;
    const s = String(value).toLowerCase();
    if (["1","true","t","yes","y","on"].includes(s)) return true;
    if (["0","false","f","no","n","off"].includes(s)) return false;
    return value;
  }

  // date/timestamp/timestamptz
  if (type.includes("date") || type.includes("time")) {
    return value === null ? null : String(value);
  }

  // arrays/json/jsonb etc – pass through
  return value;
}


// Keep only keys that exist in the table (case-insensitive) and may be written.
function filterToKnownColumns(obj, typeMap) {
  const out = {};
  for (const [k, v] of Object.entries(obj || {})) {
    const lc = String(k).toLowerCase();

    if (RESERVED_WF_COLUMNS.has(lc)) continue;
    if (!isWritableColumn(lc)) continue;

    if (typeMap.has(lc)) {
      // ✅ store under the DB column name (lowercase) so it matches the table
      out[lc] = coerceByType(v, typeMap.get(lc));
    }
  }
  return out;
}



const RESERVED_WF_COLUMNS = new Set([
  'performer',
  'wf_status',
  'review_requestor',
  'reviewer',
  'initiator',
  'audit_trail',
  'step_comments',
]);


router.post("/rows/:table", async (req, res) => {
  try {
    const rawTable = req.params.table;        // e.g. "custwf_sample_workflow"
    if (rejectTable(rawTable, res)) return;
    const scope = await openTable(req, res, rawTable, { write: true });
    if (!scope) return;
    const table = sqlIdent(rawTable);        // quoted identifier

    const typeMap = await getColumnTypes(rawTable);
    const clean = filterToKnownColumns(req.body || {}, typeMap);

    if (!Object.keys(clean).some((c) => c !== "tenant_id")) {
      return res.status(400).json({ error: "no valid columns to insert" });
    }
    const row0 = scope.stamp(clean);
    const cols = Object.keys(row0);
    if (!cols.length) {
      return res.status(400).json({ error: "no valid columns to insert" });
    }

    const placeholders = cols.map((_, i) => `$${i + 1}`);
    const values = cols.map((c) => row0[c]);

    const insertSql = `
      INSERT INTO "${table}" (${cols.map((c) => `"${c}"`).join(",")})
      VALUES (${placeholders.join(",")})
      RETURNING *;
    `;
    const insertResult = await pool.query(insertSql, values);
    const row = insertResult.rows?.[0];

    if (!row) {
      return res.status(500).json({ error: "Insert failed (no row returned)" });
    }

    // ✅ Just return the id; no more audit_trail on custwf_*
    return res.json({ id: row.id });
  } catch (e) {
    console.error("POST /db/rows failed:", e);
    res.status(400).json({ error: e.message });
  }
});



router.put("/rows/:table/:id", async (req, res) => {
  try {
    const rawTable = req.params.table;
    if (rejectTable(rawTable, res)) return;
    const scope = await openTable(req, res, rawTable, { write: true });
    if (!scope) return;
    const table = sqlIdent(rawTable);
    const id = req.params.id;

    // ✅ use the helpers
    const typeMap = await getColumnTypes(rawTable);
    const clean = scope.strip(filterToKnownColumns(req.body || {}, typeMap));

    const cols = Object.keys(clean);
    if (!cols.length) return res.json({ ok: true });

    const sets = cols.map((c, i) => `"${c}" = $${i + 1}`).join(", ");
    const values = cols.map(c => clean[c]);

    const text = `UPDATE "${table}" SET ${sets} WHERE id = $${cols.length + 1}${scope.and}`;
    const { rowCount } = await pool.query(text, [...values, id]);
    if (!rowCount && scope.custom) return res.status(404).json({ error: "Row not found" });

    res.json({ ok: true });
  } catch (e) {
    console.error("PUT /db/rows failed:", e);
    res.status(400).json({ error: e.message });
  }
});



module.exports = router;