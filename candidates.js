"use strict";

const router  = require("express").Router();
const path    = require("path");
const fs      = require("fs");
const { query, run, get } = require("../config/db");
const { authenticate, authorize } = require("../middleware/auth");
const { upload, UPLOAD_DIR } = require("../middleware/upload");

// ── GET /api/candidates/profile ───────────────────────────────────────────────
router.get("/profile", authenticate, authorize("candidate"), (req, res) => {
  const profile = get("SELECT * FROM candidates WHERE user_id = ?", [req.user.id]);
  if (!profile) return res.status(404).json({ error: "Profile not found" });
  profile.skills = safeJSON(profile.skills);

  const resumes = query("SELECT * FROM resumes WHERE candidate_id = ? ORDER BY uploaded_at DESC", [profile.id]);
  return res.json({ profile, resumes });
});

// ── PATCH /api/candidates/profile ─────────────────────────────────────────────
router.patch("/profile", authenticate, authorize("candidate"), (req, res) => {
  const cand = get("SELECT id FROM candidates WHERE user_id = ?", [req.user.id]);
  if (!cand) return res.status(404).json({ error: "Profile not found" });

  const fields = [];
  const params = [];
  const allowed = ["full_name","phone","location","headline","bio","experience_years"];

  for (const key of allowed) {
    if (req.body[key] !== undefined) { fields.push(`${key} = ?`); params.push(req.body[key]); }
  }
  if (req.body.skills !== undefined) {
    fields.push("skills = ?");
    params.push(JSON.stringify(req.body.skills));
  }

  if (!fields.length) return res.status(400).json({ error: "No fields to update" });
  params.push(cand.id);
  run(`UPDATE candidates SET ${fields.join(", ")} WHERE id = ?`, params);
  return res.json({ message: "Profile updated" });
});

// ── POST /api/candidates/resumes — Upload resume ──────────────────────────────
router.post("/resumes",
  authenticate, authorize("candidate"),
  upload.single("resume"),
  (req, res) => {
    if (!req.file) return res.status(400).json({ error: "No file uploaded" });

    const cand = get("SELECT id FROM candidates WHERE user_id = ?", [req.user.id]);
    if (!cand) return res.status(404).json({ error: "Candidate profile not found" });

    const makePrimary = req.body.is_primary === "true" || req.body.is_primary === true;

    // Only one primary resume at a time
    if (makePrimary) {
      run("UPDATE resumes SET is_primary = 0 WHERE candidate_id = ?", [cand.id]);
    }

    const { lastId } = run(
      `INSERT INTO resumes (candidate_id, filename, original_name, file_size, mime_type, is_primary)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [cand.id, req.file.filename, req.file.originalname, req.file.size, req.file.mimetype, makePrimary ? 1 : 0]
    );

    return res.status(201).json({
      message: "Resume uploaded successfully",
      resume: {
        id: lastId,
        filename: req.file.filename,
        original_name: req.file.originalname,
        file_size: req.file.size,
        is_primary: makePrimary,
      }
    });
  }
);

// ── GET /api/candidates/resumes ───────────────────────────────────────────────
router.get("/resumes", authenticate, authorize("candidate"), (req, res) => {
  const cand = get("SELECT id FROM candidates WHERE user_id = ?", [req.user.id]);
  if (!cand) return res.status(404).json({ error: "Profile not found" });
  const resumes = query(
    "SELECT * FROM resumes WHERE candidate_id = ? ORDER BY uploaded_at DESC",
    [cand.id]
  );
  return res.json(resumes);
});

// ── DELETE /api/candidates/resumes/:id ───────────────────────────────────────
router.delete("/resumes/:id", authenticate, authorize("candidate"), (req, res) => {
  const cand   = get("SELECT id FROM candidates WHERE user_id = ?", [req.user.id]);
  const resume = get("SELECT * FROM resumes WHERE id = ? AND candidate_id = ?", [req.params.id, cand?.id]);
  if (!resume) return res.status(404).json({ error: "Resume not found" });

  // Remove file from disk
  const filePath = path.join(UPLOAD_DIR, resume.filename);
  if (fs.existsSync(filePath)) fs.unlinkSync(filePath);

  run("DELETE FROM resumes WHERE id = ?", [resume.id]);
  return res.json({ message: "Resume deleted" });
});

// ── PATCH /api/candidates/resumes/:id/primary ────────────────────────────────
router.patch("/resumes/:id/primary", authenticate, authorize("candidate"), (req, res) => {
  const cand   = get("SELECT id FROM candidates WHERE user_id = ?", [req.user.id]);
  const resume = get("SELECT * FROM resumes WHERE id = ? AND candidate_id = ?", [req.params.id, cand?.id]);
  if (!resume) return res.status(404).json({ error: "Resume not found" });

  run("UPDATE resumes SET is_primary = 0 WHERE candidate_id = ?", [cand.id]);
  run("UPDATE resumes SET is_primary = 1 WHERE id = ?", [resume.id]);
  return res.json({ message: "Primary resume updated" });
});

// ── GET /api/candidates/saved-jobs ────────────────────────────────────────────
router.get("/saved-jobs", authenticate, authorize("candidate"), (req, res) => {
  const cand = get("SELECT id FROM candidates WHERE user_id = ?", [req.user.id]);
  if (!cand) return res.status(404).json({ error: "Profile not found" });

  const jobs = query(
    `SELECT j.*, e.company_name, e.logo_url, sj.saved_at
     FROM saved_jobs sj
     JOIN jobs j ON j.id = sj.job_id
     JOIN employers e ON e.id = j.employer_id
     WHERE sj.candidate_id = ?
     ORDER BY sj.saved_at DESC`,
    [cand.id]
  );
  return res.json(jobs);
});

// ── POST /api/candidates/saved-jobs/:jobId ────────────────────────────────────
router.post("/saved-jobs/:jobId", authenticate, authorize("candidate"), (req, res) => {
  const cand = get("SELECT id FROM candidates WHERE user_id = ?", [req.user.id]);
  const job  = get("SELECT id FROM jobs WHERE id = ?", [req.params.jobId]);
  if (!job) return res.status(404).json({ error: "Job not found" });

  const existing = get("SELECT id FROM saved_jobs WHERE candidate_id = ? AND job_id = ?", [cand.id, job.id]);
  if (existing) {
    run("DELETE FROM saved_jobs WHERE id = ?", [existing.id]);
    return res.json({ saved: false, message: "Job removed from saved list" });
  }

  run("INSERT INTO saved_jobs (candidate_id, job_id) VALUES (?, ?)", [cand.id, job.id]);
  return res.status(201).json({ saved: true, message: "Job saved" });
});

function safeJSON(v) { try { return v ? JSON.parse(v) : []; } catch { return []; } }

module.exports = router;
