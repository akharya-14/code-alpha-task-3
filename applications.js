"use strict";

const router = require("express").Router();
const { body, validationResult } = require("express-validator");
const { query, run, get } = require("../config/db");
const { authenticate, authorize } = require("../middleware/auth");
const { notify } = require("../utils/notify");

const VALID_STATUSES = ["applied","reviewing","shortlisted","interview","offered","rejected","withdrawn"];

// ── POST /api/applications — Apply for a job ──────────────────────────────────
router.post("/",
  authenticate, authorize("candidate"),
  body("job_id").isInt(),
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(422).json({ errors: errors.array() });

    const cand = get("SELECT * FROM candidates WHERE user_id = ?", [req.user.id]);
    if (!cand)  return res.status(404).json({ error: "Candidate profile not found" });

    const { job_id, resume_id, cover_letter } = req.body;

    const job = get("SELECT * FROM jobs WHERE id = ? AND is_active = 1", [job_id]);
    if (!job)  return res.status(404).json({ error: "Job not found or closed" });

    const already = get("SELECT id FROM applications WHERE job_id = ? AND candidate_id = ?", [job_id, cand.id]);
    if (already)  return res.status(409).json({ error: "You have already applied for this job" });

    // Validate resume ownership if provided
    let resumeId = resume_id || null;
    if (resumeId) {
      const resume = get("SELECT id FROM resumes WHERE id = ? AND candidate_id = ?", [resumeId, cand.id]);
      if (!resume) return res.status(400).json({ error: "Invalid resume" });
    } else {
      // Auto-attach primary resume if available
      const primary = get("SELECT id FROM resumes WHERE candidate_id = ? AND is_primary = 1", [cand.id]);
      if (primary) resumeId = primary.id;
    }

    const { lastId } = run(
      `INSERT INTO applications (job_id, candidate_id, resume_id, cover_letter)
       VALUES (?, ?, ?, ?)`,
      [job_id, cand.id, resumeId, cover_letter || null]
    );

    // Notify employer
    const employer = get(
      `SELECT u.id AS user_id FROM employers e JOIN users u ON u.id = e.user_id WHERE e.id = ?`,
      [job.employer_id]
    );
    if (employer) {
      notify(
        employer.user_id,
        "application_received",
        "New Application Received",
        `${cand.full_name} applied for "${job.title}"`,
        { application_id: lastId, job_id: job.id, candidate_id: cand.id }
      );
    }

    return res.status(201).json({ message: "Application submitted successfully", applicationId: lastId });
  }
);

// ── GET /api/applications/mine — Candidate: my applications ──────────────────
router.get("/mine", authenticate, authorize("candidate"), (req, res) => {
  const cand = get("SELECT id FROM candidates WHERE user_id = ?", [req.user.id]);
  if (!cand) return res.status(404).json({ error: "Profile not found" });

  const { status, page = 1, limit = 10 } = req.query;
  const conditions = ["a.candidate_id = ?"];
  const params     = [cand.id];

  if (status && VALID_STATUSES.includes(status)) {
    conditions.push("a.status = ?");
    params.push(status);
  }

  const WHERE = conditions.join(" AND ");
  const pg    = Math.max(1, parseInt(page));
  const lim   = Math.min(50, parseInt(limit));
  const off   = (pg - 1) * lim;

  const total = get(`SELECT COUNT(*) AS n FROM applications a WHERE ${WHERE}`, params)?.n || 0;

  const apps = query(
    `SELECT a.*,
            j.title AS job_title, j.location AS job_location, j.job_type,
            e.company_name, e.logo_url
     FROM applications a
     JOIN jobs j ON j.id = a.job_id
     JOIN employers e ON e.id = j.employer_id
     WHERE ${WHERE}
     ORDER BY a.applied_at DESC
     LIMIT ? OFFSET ?`,
    [...params, lim, off]
  );

  return res.json({ page: pg, limit: lim, total, items: apps });
});

// ── GET /api/applications/job/:jobId — Employer: applications for a job ───────
router.get("/job/:jobId", authenticate, authorize("employer", "admin"), (req, res) => {
  const job = get("SELECT * FROM jobs WHERE id = ?", [req.params.jobId]);
  if (!job) return res.status(404).json({ error: "Job not found" });

  // Employers can only see their own job's applications
  if (req.user.role === "employer") {
    const employer = get("SELECT id FROM employers WHERE user_id = ?", [req.user.id]);
    if (!employer || job.employer_id !== employer.id)
      return res.status(403).json({ error: "Not your job listing" });
  }

  const { status, page = 1, limit = 20 } = req.query;
  const conditions = ["a.job_id = ?"];
  const params     = [req.params.jobId];

  if (status && VALID_STATUSES.includes(status)) {
    conditions.push("a.status = ?");
    params.push(status);
  }

  const WHERE = conditions.join(" AND ");
  const pg    = Math.max(1, parseInt(page));
  const lim   = Math.min(100, parseInt(limit));
  const off   = (pg - 1) * lim;

  const total = get(`SELECT COUNT(*) AS n FROM applications a WHERE ${WHERE}`, params)?.n || 0;

  const apps = query(
    `SELECT a.*,
            c.full_name, c.headline, c.location AS candidate_location,
            c.experience_years, c.skills,
            r.original_name AS resume_name, r.filename AS resume_file,
            u.email AS candidate_email
     FROM applications a
     JOIN candidates c ON c.id = a.candidate_id
     JOIN users u ON u.id = c.user_id
     LEFT JOIN resumes r ON r.id = a.resume_id
     WHERE ${WHERE}
     ORDER BY a.applied_at DESC
     LIMIT ? OFFSET ?`,
    [...params, lim, off]
  ).map(a => ({ ...a, skills: safeJSON(a.skills) }));

  return res.json({ page: pg, limit: lim, total, items: apps });
});

// ── PATCH /api/applications/:id/status — Employer: update status ──────────────
router.patch("/:id/status",
  authenticate, authorize("employer", "admin"),
  body("status").isIn(VALID_STATUSES),
  (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(422).json({ errors: errors.array() });

    const app = get(
      `SELECT a.*, j.employer_id, j.title AS job_title, c.user_id AS candidate_user_id, c.full_name
       FROM applications a
       JOIN jobs j ON j.id = a.job_id
       JOIN candidates c ON c.id = a.candidate_id
       WHERE a.id = ?`,
      [req.params.id]
    );
    if (!app) return res.status(404).json({ error: "Application not found" });

    if (req.user.role === "employer") {
      const employer = get("SELECT id FROM employers WHERE user_id = ?", [req.user.id]);
      if (!employer || app.employer_id !== employer.id)
        return res.status(403).json({ error: "Not your job's application" });
    }

    const { status, employer_notes } = req.body;

    run(
      `UPDATE applications SET status = ?, employer_notes = COALESCE(?, employer_notes),
       updated_at = datetime('now') WHERE id = ?`,
      [status, employer_notes || null, app.id]
    );

    // Notify candidate
    const statusMessages = {
      reviewing:   "Your application is being reviewed",
      shortlisted: "🎉 You've been shortlisted!",
      interview:   "🎉 You've been invited for an interview!",
      offered:     "🎉 Congratulations! You have received a job offer!",
      rejected:    "Your application was not selected at this time",
      withdrawn:   "Your application has been withdrawn",
    };

    notify(
      app.candidate_user_id,
      "status_changed",
      `Application Update: ${app.job_title}`,
      statusMessages[status] || `Status changed to ${status}`,
      { application_id: app.id, status }
    );

    return res.json({ message: "Application status updated", status });
  }
);

// ── PATCH /api/applications/:id/withdraw — Candidate: withdraw ────────────────
router.patch("/:id/withdraw", authenticate, authorize("candidate"), (req, res) => {
  const cand = get("SELECT id FROM candidates WHERE user_id = ?", [req.user.id]);
  const app  = get("SELECT * FROM applications WHERE id = ? AND candidate_id = ?", [req.params.id, cand?.id]);
  if (!app) return res.status(404).json({ error: "Application not found" });

  if (["offered","rejected"].includes(app.status))
    return res.status(400).json({ error: "Cannot withdraw at this stage" });

  run("UPDATE applications SET status = 'withdrawn', updated_at = datetime('now') WHERE id = ?", [app.id]);
  return res.json({ message: "Application withdrawn" });
});

// ── GET /api/applications/:id — Single application detail ─────────────────────
router.get("/:id", authenticate, (req, res) => {
  const app = get(
    `SELECT a.*,
            j.title AS job_title, j.location, j.job_type, j.employer_id,
            c.full_name, c.headline, c.skills, c.experience_years,
            r.original_name AS resume_name, r.filename AS resume_file,
            e.company_name
     FROM applications a
     JOIN jobs j ON j.id = a.job_id
     JOIN candidates c ON c.id = a.candidate_id
     JOIN employers e ON e.id = j.employer_id
     LEFT JOIN resumes r ON r.id = a.resume_id
     WHERE a.id = ?`,
    [req.params.id]
  );
  if (!app) return res.status(404).json({ error: "Application not found" });

  // Access control
  if (req.user.role === "candidate") {
    const cand = get("SELECT id FROM candidates WHERE user_id = ?", [req.user.id]);
    if (!cand || app.candidate_id !== cand.id)
      return res.status(403).json({ error: "Forbidden" });
  } else if (req.user.role === "employer") {
    const emp = get("SELECT id FROM employers WHERE user_id = ?", [req.user.id]);
    if (!emp || app.employer_id !== emp.id)
      return res.status(403).json({ error: "Forbidden" });
  }

  return res.json({ ...app, skills: safeJSON(app.skills) });
});

function safeJSON(v) { try { return v ? JSON.parse(v) : []; } catch { return []; } }

module.exports = router;
