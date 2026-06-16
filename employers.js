"use strict";

const router = require("express").Router();
const { query, run, get } = require("../config/db");
const { authenticate, authorize } = require("../middleware/auth");

// ── GET /api/employers/:id — Public employer profile ─────────────────────────
router.get("/:id", (req, res) => {
  const employer = get("SELECT * FROM employers WHERE id = ?", [req.params.id]);
  if (!employer) return res.status(404).json({ error: "Employer not found" });

  const jobs = query(
    `SELECT j.*, (SELECT COUNT(*) FROM applications a WHERE a.job_id = j.id) AS application_count
     FROM jobs j WHERE j.employer_id = ? AND j.is_active = 1 ORDER BY j.created_at DESC LIMIT 10`,
    [employer.id]
  );

  return res.json({ employer, active_jobs: jobs });
});

// ── PATCH /api/employers/profile — Update employer profile ────────────────────
router.patch("/profile", authenticate, authorize("employer"), (req, res) => {
  const employer = get("SELECT id FROM employers WHERE user_id = ?", [req.user.id]);
  if (!employer) return res.status(404).json({ error: "Employer profile not found" });

  const fields  = [];
  const params  = [];
  const allowed = ["company_name","industry","website","logo_url","description","location","size"];

  for (const key of allowed) {
    if (req.body[key] !== undefined) { fields.push(`${key} = ?`); params.push(req.body[key]); }
  }

  if (!fields.length) return res.status(400).json({ error: "No fields to update" });
  params.push(employer.id);
  run(`UPDATE employers SET ${fields.join(", ")} WHERE id = ?`, params);
  return res.json({ message: "Employer profile updated" });
});

// ── GET /api/employers/dashboard/stats — Employer stats ───────────────────────
router.get("/dashboard/stats", authenticate, authorize("employer"), (req, res) => {
  const employer = get("SELECT id FROM employers WHERE user_id = ?", [req.user.id]);
  if (!employer) return res.status(404).json({ error: "Employer profile not found" });

  const totalJobs      = get("SELECT COUNT(*) AS n FROM jobs WHERE employer_id = ?", [employer.id])?.n || 0;
  const activeJobs     = get("SELECT COUNT(*) AS n FROM jobs WHERE employer_id = ? AND is_active = 1", [employer.id])?.n || 0;
  const totalApps      = get(
    "SELECT COUNT(*) AS n FROM applications a JOIN jobs j ON j.id = a.job_id WHERE j.employer_id = ?",
    [employer.id]
  )?.n || 0;
  const totalViews     = get("SELECT COALESCE(SUM(views), 0) AS n FROM jobs WHERE employer_id = ?", [employer.id])?.n || 0;

  const byStatus = query(
    `SELECT a.status, COUNT(*) AS count
     FROM applications a JOIN jobs j ON j.id = a.job_id
     WHERE j.employer_id = ?
     GROUP BY a.status`,
    [employer.id]
  );

  const topJobs = query(
    `SELECT j.id, j.title, j.views,
            (SELECT COUNT(*) FROM applications a WHERE a.job_id = j.id) AS applications
     FROM jobs j WHERE j.employer_id = ?
     ORDER BY applications DESC LIMIT 5`,
    [employer.id]
  );

  const recentApps = query(
    `SELECT a.id, a.status, a.applied_at, c.full_name, j.title AS job_title
     FROM applications a
     JOIN jobs j ON j.id = a.job_id
     JOIN candidates c ON c.id = a.candidate_id
     WHERE j.employer_id = ?
     ORDER BY a.applied_at DESC LIMIT 10`,
    [employer.id]
  );

  return res.json({
    summary: { totalJobs, activeJobs, totalApps, totalViews },
    applications_by_status: byStatus,
    top_jobs: topJobs,
    recent_applications: recentApps,
  });
});

module.exports = router;
