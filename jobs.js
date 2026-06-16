"use strict";

const router = require("express").Router();
const { body, query: qv, validationResult } = require("express-validator");
const { query, run, get } = require("../config/db");
const { authenticate, authorize, optionalAuth } = require("../middleware/auth");

// ── GET /api/jobs — Search & filter ──────────────────────────────────────────
router.get("/", optionalAuth, (req, res) => {
  const {
    q, location, job_type, category,
    experience_min, experience_max,
    salary_min, salary_max,
    page = 1, limit = 10, sort = "newest"
  } = req.query;

  const conditions = ["j.is_active = 1"];
  const params     = [];

  if (q) {
    conditions.push("(j.title LIKE ? OR j.description LIKE ? OR j.skills_required LIKE ?)");
    params.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }
  if (location) {
    conditions.push("j.location LIKE ?");
    params.push(`%${location}%`);
  }
  if (job_type)  { conditions.push("j.job_type = ?");        params.push(job_type); }
  if (category)  { conditions.push("j.category LIKE ?");     params.push(`%${category}%`); }
  if (experience_min !== undefined) { conditions.push("j.experience_min >= ?"); params.push(Number(experience_min)); }
  if (experience_max !== undefined) { conditions.push("(j.experience_max IS NULL OR j.experience_max <= ?)"); params.push(Number(experience_max)); }
  if (salary_min !== undefined) { conditions.push("(j.salary_min IS NULL OR j.salary_min >= ?)"); params.push(Number(salary_min)); }
  if (salary_max !== undefined) { conditions.push("(j.salary_max IS NULL OR j.salary_max <= ?)"); params.push(Number(salary_max)); }

  const WHERE  = conditions.join(" AND ");
  const ORDER  = sort === "salary_high" ? "j.salary_max DESC"
               : sort === "salary_low"  ? "j.salary_min ASC"
               : sort === "oldest"      ? "j.created_at ASC"
               : "j.created_at DESC";

  const pg  = Math.max(1, parseInt(page));
  const lim = Math.min(50, parseInt(limit));
  const off = (pg - 1) * lim;

  const total = get(`SELECT COUNT(*) AS n FROM jobs j WHERE ${WHERE}`, params)?.n || 0;

  const jobs = query(
    `SELECT j.*,
            e.company_name, e.logo_url, e.location AS company_location,
            (SELECT COUNT(*) FROM applications a WHERE a.job_id = j.id) AS application_count
     FROM jobs j
     JOIN employers e ON e.id = j.employer_id
     WHERE ${WHERE}
     ORDER BY ${ORDER}
     LIMIT ? OFFSET ?`,
    [...params, lim, off]
  ).map(parseJob);

  // If candidate is logged in, flag which jobs they've saved / applied to
  if (req.user?.role === "candidate") {
    const cand = get("SELECT id FROM candidates WHERE user_id = ?", [req.user.id]);
    if (cand) {
      const applied = new Set(
        query("SELECT job_id FROM applications WHERE candidate_id = ?", [cand.id]).map(r => r.job_id)
      );
      const saved = new Set(
        query("SELECT job_id FROM saved_jobs WHERE candidate_id = ?", [cand.id]).map(r => r.job_id)
      );
      jobs.forEach(j => {
        j.has_applied = applied.has(j.id);
        j.is_saved    = saved.has(j.id);
      });
    }
  }

  return res.json({ page: pg, limit: lim, total, items: jobs });
});

// ── GET /api/jobs/categories — Distinct categories ───────────────────────────
router.get("/categories", (_req, res) => {
  const cats = query(
    "SELECT DISTINCT category, COUNT(*) AS count FROM jobs WHERE is_active = 1 AND category IS NOT NULL GROUP BY category ORDER BY count DESC"
  );
  res.json(cats);
});

// ── GET /api/jobs/:id ─────────────────────────────────────────────────────────
router.get("/:id", optionalAuth, (req, res) => {
  const job = get(
    `SELECT j.*,
            e.company_name, e.logo_url, e.industry, e.description AS company_description,
            e.website, e.location AS company_location, e.size AS company_size,
            (SELECT COUNT(*) FROM applications a WHERE a.job_id = j.id) AS application_count
     FROM jobs j
     JOIN employers e ON e.id = j.employer_id
     WHERE j.id = ?`,
    [req.params.id]
  );
  if (!job) return res.status(404).json({ error: "Job not found" });

  // Increment view count (fire and forget)
  run("UPDATE jobs SET views = views + 1 WHERE id = ?", [job.id]);

  return res.json(parseJob(job));
});

// ── POST /api/jobs — Create listing (employer only) ──────────────────────────
router.post("/",
  authenticate, authorize("employer"),
  body("title").notEmpty(),
  body("description").notEmpty(),
  body("location").notEmpty(),
  body("job_type").isIn(["full-time","part-time","contract","internship","remote"]),
  (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(422).json({ errors: errors.array() });

    const employer = get("SELECT id FROM employers WHERE user_id = ?", [req.user.id]);
    if (!employer) return res.status(404).json({ error: "Employer profile not found" });

    const {
      title, description, requirements, responsibilities,
      location, job_type, experience_min, experience_max,
      salary_min, salary_max, salary_currency,
      skills_required, category, deadline
    } = req.body;

    const { lastId } = run(
      `INSERT INTO jobs
         (employer_id, title, description, requirements, responsibilities,
          location, job_type, experience_min, experience_max,
          salary_min, salary_max, salary_currency,
          skills_required, category, deadline)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        employer.id, title, description,
        requirements || null, responsibilities || null,
        location, job_type,
        experience_min || 0, experience_max || null,
        salary_min || null, salary_max || null, salary_currency || "USD",
        skills_required ? JSON.stringify(skills_required) : null,
        category || null, deadline || null
      ]
    );

    return res.status(201).json({ message: "Job posted successfully", jobId: lastId });
  }
);

// ── PATCH /api/jobs/:id — Update listing ─────────────────────────────────────
router.patch("/:id", authenticate, authorize("employer"), (req, res) => {
  const employer = get("SELECT id FROM employers WHERE user_id = ?", [req.user.id]);
  const job      = get("SELECT * FROM jobs WHERE id = ? AND employer_id = ?", [req.params.id, employer?.id]);
  if (!job) return res.status(404).json({ error: "Job not found or not yours" });

  const fields  = ["updated_at = datetime('now')"];
  const params  = [];
  const allowed = [
    "title","description","requirements","responsibilities","location","job_type",
    "experience_min","experience_max","salary_min","salary_max","salary_currency",
    "category","deadline","is_active"
  ];

  for (const key of allowed) {
    if (req.body[key] !== undefined) {
      fields.push(`${key} = ?`);
      params.push(req.body[key]);
    }
  }
  if (req.body.skills_required !== undefined) {
    fields.push("skills_required = ?");
    params.push(JSON.stringify(req.body.skills_required));
  }

  params.push(req.params.id);
  run(`UPDATE jobs SET ${fields.join(", ")} WHERE id = ?`, params);
  return res.json({ message: "Job updated" });
});

// ── DELETE /api/jobs/:id ──────────────────────────────────────────────────────
router.delete("/:id", authenticate, authorize("employer", "admin"), (req, res) => {
  const employer = req.user.role === "admin"
    ? get("SELECT id FROM employers WHERE id = (SELECT employer_id FROM jobs WHERE id = ?)", [req.params.id])
    : get("SELECT id FROM employers WHERE user_id = ?", [req.user.id]);

  const job = get("SELECT id FROM jobs WHERE id = ?", [req.params.id]);
  if (!job) return res.status(404).json({ error: "Job not found" });

  run("DELETE FROM jobs WHERE id = ?", [req.params.id]);
  return res.json({ message: "Job deleted" });
});

// ── GET /api/jobs/employer/mine — My listings ─────────────────────────────────
router.get("/employer/mine", authenticate, authorize("employer"), (req, res) => {
  const employer = get("SELECT id FROM employers WHERE user_id = ?", [req.user.id]);
  if (!employer) return res.status(404).json({ error: "Employer profile not found" });

  const jobs = query(
    `SELECT j.*,
            (SELECT COUNT(*) FROM applications a WHERE a.job_id = j.id) AS application_count,
            (SELECT COUNT(*) FROM applications a WHERE a.job_id = j.id AND a.status = 'applied') AS new_applications
     FROM jobs j WHERE j.employer_id = ? ORDER BY j.created_at DESC`,
    [employer.id]
  ).map(parseJob);

  return res.json(jobs);
});

// ── Shared parser ─────────────────────────────────────────────────────────────
function parseJob(j) {
  return {
    ...j,
    skills_required: safeJSON(j.skills_required),
    is_active: !!j.is_active,
  };
}
function safeJSON(v) { try { return v ? JSON.parse(v) : []; } catch { return []; } }

module.exports = router;
