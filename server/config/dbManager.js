// server/config/dbManager.js
// Reads, tests and saves the database settings used by the admin
// "Database Settings" page (/api/admin/db-settings).
//
// Settings are stored in config/dbconfig.json. The shared pool in ../db.js is
// created once at startup, so saved settings apply after a server restart.
// Values in server/.env take precedence over dbconfig.json (see server.js).
const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');

const CONFIG_PATH = path.join(__dirname, 'dbconfig.json');
const KEYS = ['DB_HOST', 'DB_PORT', 'DB_NAME', 'DB_USER', 'DB_PASSWORD', 'DB_SSL'];

function loadRaw() {
  try {
    let raw = fs.readFileSync(CONFIG_PATH, 'utf8');
    if (raw.charCodeAt(0) === 0xfeff) raw = raw.slice(1);
    return JSON.parse(raw || '{}');
  } catch (_) {
    return {};
  }
}

// The settings the running pool was built from (env wins, as in db.js).
function effectiveConfig() {
  const raw = loadRaw();
  const pick = (k) => (process.env[k] !== undefined && process.env[k] !== '' ? process.env[k] : raw[k]);
  return {
    host: pick('DB_HOST'),
    port: Number(pick('DB_PORT')) || 5432,
    database: pick('DB_NAME'),
    user: pick('DB_USER'),
    password: pick('DB_PASSWORD'),
    ssl: String(pick('DB_SSL') ?? 'false').toLowerCase() === 'true',
  };
}

async function testConnection(cfg) {
  const pool = new Pool(cfg);
  try {
    await pool.query('SELECT 1');
  } finally {
    await pool.end().catch(() => {});
  }
}

// Validates, tests, then writes dbconfig.json. Returns { restartRequired, envOverrides }.
async function applyRaw(input) {
  const toSave = {};
  for (const k of KEYS) if (input[k] !== undefined) toSave[k] = input[k];
  toSave.DB_PORT = Number(toSave.DB_PORT) || 5432;
  toSave.DB_SSL = String(toSave.DB_SSL ?? 'false').toLowerCase() === 'true';

  await testConnection({
    host: toSave.DB_HOST,
    port: toSave.DB_PORT,
    database: toSave.DB_NAME,
    user: toSave.DB_USER,
    password: String(toSave.DB_PASSWORD ?? ''),
    ssl: toSave.DB_SSL ? { rejectUnauthorized: false } : false,
    max: 1,
    connectionTimeoutMillis: 5000,
  });

  fs.writeFileSync(CONFIG_PATH, JSON.stringify(toSave, null, 2), 'utf8');

  return { restartRequired: true, envOverrides: envFileKeys() };
}

// Keys set in server/.env win at startup, so a saved value for them has no effect.
function envFileKeys() {
  try {
    const parsed = require('dotenv').parse(fs.readFileSync(path.join(__dirname, '..', '.env')));
    return KEYS.filter((k) => parsed[k] !== undefined && parsed[k] !== '');
  } catch (_) {
    return [];
  }
}

module.exports = { loadRaw, effectiveConfig, testConnection, applyRaw, CONFIG_PATH };
