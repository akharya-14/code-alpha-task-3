"use strict";

const router  = require("express").Router();
const bcrypt  = require("bcryptjs");
const { query, run, get } = require("../config/db");
const { authenticate, authorize } = require("../middleware/auth");

const guard = [authenticate, authorize("admin")];

// ── GET /api/admin/stats — Platform-wide stats ────────────────────────────────
router.get("/stats", ...guard, (_req, res) => {
  const users        = get("SELECT COUNT(*) AS n FROM users")?.n || 0;
  const employers    = get("SELECT COUNT(*) AS n FROM employers")?.n || 0;
  const candidates   = get("SELECT COUNT(*) AS n FROM candidates")?.n || 0;
  const jobs_total   = get("SELECT COUNT(*) AS n FROM jobs")?.n || 0;
  const jobs_active  = get("SELECT COUNT(*) AS n FROM jobs WHERE is_active = 1")?.n || 0;
  const applications = get("SELECT COUNT(*) AS n FROM applications")?.n || 0;
  const resumes      = get("SELECT COUNT(*) AS n FROM resumes")?.n || 0;

  const apps_by_status = query("SELECT status, COUNT(*) AS count FROM applications GROUP BY status");
  const jobs_by_type   = query("SELECT job_type, COUNT(*) AS count FROM jobs GROUP BY job_type");
  const jobs_by_cat    = query("SELECT category, COUNT(*) AS count FROM jobs WHERE category IS NOT NULL GROUP BY category ORDER BY count DESC LIMIT 10");

  const recent_jobs = query(
    `SELECT j.id, j.title, j.created_at, j.is_active, e.company_name
     FROM jobs j JOIN employers e ON e.id = j.employer_id
     ORDER BY j.created_at DESC LIMIT 10`
  );

  const recent_users = query(
    "SELECT id, email, role, is_active, created_at FROM users ORDER BY created_at DESC LIMIT 10"
  );

  return res.json({
    summary: { users, employers, candidates, jobs_total, jobs_active, applications, resumes },
    applications_by_status: apps_by_status,
    jobs_by_type,
    jobs_by_category: jobs_by_cat,
    recent_jobs,
    recent_users,
  });
});

// ── GET /api/admin/users — List all users ─────────────────────────────────────
router.get("/users", ...guard, (req, res) => {
  const { role, is_active, page = 1, limit = 20, q } = req.query;
  const conditions = ["1=1"];
  const params     = [];

  if (role)       { conditions.push("role = ?");          params.push(role); }
  if (is_active !== undefined) { conditions.push("is_active = ?"); params.push(Number(is_active)); }
  if (q)          { conditions.push("email LIKE ?");      params.push(`%${q}%`); }

  const WHERE = conditions.join(" AND ");
  const pg    = Math.max(1, parseInt(page));
  const lim   = Math.min(100, parseInt(limit));
  const off   = (pg - 1) * lim;

  const total = get(`SELECT COUNT(*) AS n FROM users WHERE ${WHERE}`, params)?.n || 0;
  const users = query(
    `SELECT id, email, role, is_active, created_at, updated_at
     FROM users WHERE ${WHERE} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
    [...params, lim, off]
  );

  return res.json({ page: pg, limit: lim, total, items: users });
});

// ── PATCH /api/admin/users/:id — Toggle active / change role ─────────────────
router.patch("/users/:id", ...guard, (req, res) => {
  const user = get("SELECT * FROM users WHERE id = ?", [req.params.id]);
  if (!user) return res.status(404).json({ error: "User not found" });

  const { is_active, role } = req.body;
  const fields  = ["updated_at = datetime('now')"];
  const params  = [];

  if (is_active !== undefined) { fields.push("is_active = ?"); params.push(Number(is_active)); }
  if (role && ["admin","employer","candidate"].includes(role)) {
    fields.push("role = ?"); params.push(role);
  }

  params.push(req.params.id);
  run(`UPDATE users SET ${fields.join(", ")} WHERE id = ?`, params);
  return res.json({ message: "User updated" });
});

// ── DELETE /api/admin/users/:id ───────────────────────────────────────────────
router.delete("/users/:id", ...guard, (req, res) => {
  if (parseInt(req.params.id) === req.user.id)
    return res.status(400).json({ error: "Cannot delete yourself" });

  const user = get("SELECT id FROM users WHERE id = ?", [req.params.id]);
  if (!user) return res.status(404).json({ error: "User not found" });

  run("DELETE FROM users WHERE id = ?", [req.params.id]);
  return res.json({ message: "User deleted" });
});

// ── GET /api/admin/jobs — All jobs with filters ───────────────────────────────
router.get("/jobs", ...guard, (req, res) => {
  const { is_active, page = 1, limit = 20, q } = req.query;
  const conditions = ["1=1"];
  const params     = [];

  if (is_active !== undefined) { conditions.push("j.is_active = ?"); params.push(Number(is_active)); }
  if (q) { conditions.push("(j.title LIKE ? OR e.company_name LIKE ?)"); params.push(`%${q}%`, `%${q}%`); }

  const WHERE = conditions.join(" AND ");
  const pg    = Math.max(1, parseInt(page));
  const lim   = Math.min(100, parseInt(limit));
  const off   = (pg - 1) * lim;

  const total = get(
    `SELECT COUNT(*) AS n FROM jobs j JOIN employers e ON e.id = j.employer_id WHERE ${WHERE}`,
    params
  )?.n || 0;

  const jobs = query(
    `SELECT j.id, j.title, j.job_type, j.is_active, j.views, j.created_at,
            e.company_name,
            (SELECT COUNT(*) FROM applications a WHERE a.job_id = j.id) AS app_count
     FROM jobs j JOIN employers e ON e.id = j.employer_id
     WHERE ${WHERE}
     ORDER BY j.created_at DESC LIMIT ? OFFSET ?`,
    [...params, lim, off]
  );

  return res.json({ page: pg, limit: lim, total, items: jobs });
});

// ── PATCH /api/admin/jobs/:id/toggle — Toggle job active status ───────────────
router.patch("/jobs/:id/toggle", ...guard, (req, res) => {
  const job = get("SELECT id, is_active FROM jobs WHERE id = ?", [req.params.id]);
  if (!job) return res.status(404).json({ error: "Job not found" });
  run("UPDATE jobs SET is_active = ?, updated_at = datetime('now') WHERE id = ?", [job.is_active ? 0 : 1, job.id]);
  return res.json({ message: "Job status toggled", is_active: !job.is_active });
});

// ── GET /api/admin/applications — All applications ────────────────────────────
router.get("/applications", ...guard, (req, res) => {
  const { status, page = 1, limit = 20 } = req.query;
  const conditions = ["1=1"];
  const params     = [];

  if (status) { conditions.push("a.status = ?"); params.push(status); }

  const WHERE = conditions.join(" AND ");
  const pg    = Math.max(1, parseInt(page));
  const lim   = Math.min(100, parseInt(limit));
  const off   = (pg - 1) * lim;

  const total = get(`SELECT COUNT(*) AS n FROM applications a WHERE ${WHERE}`, params)?.n || 0;

  const apps = query(
    `SELECT a.id, a.status, a.applied_at,
            c.full_name, u_c.email AS candidate_email,
            j.title AS job_title, e.company_name
     FROM applications a
     JOIN candidates c ON c.id = a.candidate_id
     JOIN users u_c ON u_c.id = c.user_id
     JOIN jobs j ON j.id = a.job_id
     JOIN employers e ON e.id = j.employer_id
     WHERE ${WHERE}
     ORDER BY a.applied_at DESC LIMIT ? OFFSET ?`,
    [...params, lim, off]
  );

  return res.json({ page: pg, limit: lim, total, items: apps });
});

// ── POST /api/admin/create-admin — Create another admin ──────────────────────
router.post("/create-admin", ...guard, async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: "email and password required" });

  const existing = get("SELECT id FROM users WHERE email = ?", [email]);
  if (existing) return res.status(409).json({ error: "Email already in use" });

  const hash = await bcrypt.hash(password, 12);
  run("INSERT INTO users (email, password_hash, role) VALUES (?, ?, 'admin')", [email, hash]);
  return res.status(201).json({ message: "Admin user created" });
});

module.exports = router;
