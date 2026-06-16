"use strict";

const path     = require("path");
const fs       = require("fs");
const initSqlJs = require("sql.js");

const DB_PATH = process.env.DB_PATH
  ? path.resolve(process.env.DB_PATH)
  : path.join(__dirname, "..", "jobboard.db");

let db;

// ── Helper: run SELECT → array of plain objects ───────────────────────────────
function query(sql, params = []) {
  const res = db.exec(sql, params);
  if (!res.length) return [];
  const { columns, values } = res[0];
  return values.map(row =>
    Object.fromEntries(columns.map((c, i) => [c, row[i]]))
  );
}

// ── Helper: run INSERT / UPDATE / DELETE ──────────────────────────────────────
function run(sql, params = []) {
  db.run(sql, params);
  const lastId = query("SELECT last_insert_rowid() AS id")[0]?.id;
  save();
  return { lastId };
}

// ── Helper: single row ────────────────────────────────────────────────────────
function get(sql, params = []) {
  const rows = query(sql, params);
  return rows[0] || null;
}

// ── Persist in-memory DB to disk ──────────────────────────────────────────────
function save() {
  const data = db.export();
  fs.writeFileSync(DB_PATH, Buffer.from(data));
}

// ── Schema ────────────────────────────────────────────────────────────────────
const SCHEMA = `
PRAGMA foreign_keys = ON;

-- Users (shared auth table for all roles)
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  email         TEXT    UNIQUE NOT NULL,
  password_hash TEXT    NOT NULL,
  role          TEXT    NOT NULL CHECK(role IN ('admin','employer','candidate')),
  is_active     INTEGER NOT NULL DEFAULT 1,
  created_at    TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- Employers
CREATE TABLE IF NOT EXISTS employers (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id      INTEGER UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  company_name TEXT    NOT NULL,
  industry     TEXT,
  website      TEXT,
  logo_url     TEXT,
  description  TEXT,
  location     TEXT,
  size         TEXT,   -- e.g. "1-10", "11-50", "51-200", "201-500", "500+"
  created_at   TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- Candidates
CREATE TABLE IF NOT EXISTS candidates (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id      INTEGER UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  full_name    TEXT    NOT NULL,
  phone        TEXT,
  location     TEXT,
  headline     TEXT,
  bio          TEXT,
  skills       TEXT,   -- JSON array stored as text
  experience_years INTEGER DEFAULT 0,
  created_at   TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- Resumes
CREATE TABLE IF NOT EXISTS resumes (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  candidate_id  INTEGER NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
  filename      TEXT    NOT NULL,
  original_name TEXT    NOT NULL,
  file_size     INTEGER,
  mime_type     TEXT,
  is_primary    INTEGER NOT NULL DEFAULT 0,
  uploaded_at   TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- Job Listings
CREATE TABLE IF NOT EXISTS jobs (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  employer_id    INTEGER NOT NULL REFERENCES employers(id) ON DELETE CASCADE,
  title          TEXT    NOT NULL,
  description    TEXT    NOT NULL,
  requirements   TEXT,
  responsibilities TEXT,
  location       TEXT    NOT NULL,
  job_type       TEXT    NOT NULL CHECK(job_type IN ('full-time','part-time','contract','internship','remote')),
  experience_min INTEGER DEFAULT 0,
  experience_max INTEGER,
  salary_min     INTEGER,
  salary_max     INTEGER,
  salary_currency TEXT   DEFAULT 'USD',
  skills_required TEXT,  -- JSON array
  category       TEXT,
  is_active      INTEGER NOT NULL DEFAULT 1,
  deadline       TEXT,
  views          INTEGER NOT NULL DEFAULT 0,
  created_at     TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at     TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- Job Applications
CREATE TABLE IF NOT EXISTS applications (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id        INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  candidate_id  INTEGER NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
  resume_id     INTEGER REFERENCES resumes(id),
  cover_letter  TEXT,
  status        TEXT    NOT NULL DEFAULT 'applied'
                CHECK(status IN ('applied','reviewing','shortlisted','interview','offered','rejected','withdrawn')),
  employer_notes TEXT,
  applied_at    TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT    NOT NULL DEFAULT (datetime('now')),
  UNIQUE(job_id, candidate_id)
);

-- Saved / Bookmarked Jobs
CREATE TABLE IF NOT EXISTS saved_jobs (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  candidate_id INTEGER NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
  job_id       INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  saved_at     TEXT    NOT NULL DEFAULT (datetime('now')),
  UNIQUE(candidate_id, job_id)
);

-- Notifications
CREATE TABLE IF NOT EXISTS notifications (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type       TEXT    NOT NULL,
  title      TEXT    NOT NULL,
  message    TEXT    NOT NULL,
  is_read    INTEGER NOT NULL DEFAULT 0,
  meta       TEXT,   -- JSON payload
  created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_jobs_employer   ON jobs(employer_id);
CREATE INDEX IF NOT EXISTS idx_jobs_active     ON jobs(is_active);
CREATE INDEX IF NOT EXISTS idx_jobs_type       ON jobs(job_type);
CREATE INDEX IF NOT EXISTS idx_jobs_category   ON jobs(category);
CREATE INDEX IF NOT EXISTS idx_apps_job        ON applications(job_id);
CREATE INDEX IF NOT EXISTS idx_apps_candidate  ON applications(candidate_id);
CREATE INDEX IF NOT EXISTS idx_apps_status     ON applications(status);
CREATE INDEX IF NOT EXISTS idx_notif_user      ON notifications(user_id);
`;

async function init() {
  const SQL = await initSqlJs();
  db = fs.existsSync(DB_PATH)
    ? new SQL.Database(fs.readFileSync(DB_PATH))
    : new SQL.Database();

  db.run(SCHEMA);
  save();
  console.log("✅  Database ready:", DB_PATH);
  return db;
}

module.exports = { init, query, run, get, save };
