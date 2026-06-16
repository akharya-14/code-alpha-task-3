"use strict";

const router  = require("express").Router();
const bcrypt  = require("bcryptjs");
const { body, validationResult } = require("express-validator");
const { query, run, get } = require("../config/db");
const { signToken, authenticate } = require("../middleware/auth");

// ── POST /api/auth/register ───────────────────────────────────────────────────
router.post("/register",
  body("email").isEmail().normalizeEmail(),
  body("password").isLength({ min: 6 }),
  body("role").isIn(["employer", "candidate"]),
  body("name").notEmpty(),
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(422).json({ errors: errors.array() });

    const { email, password, role, name, company_name, industry, website, location, size } = req.body;

    const existing = get("SELECT id FROM users WHERE email = ?", [email]);
    if (existing) return res.status(409).json({ error: "Email already registered" });

    const hash = await bcrypt.hash(password, 12);
    const { lastId: userId } = run(
      "INSERT INTO users (email, password_hash, role) VALUES (?, ?, ?)",
      [email, hash, role]
    );

    if (role === "employer") {
      run(
        `INSERT INTO employers (user_id, company_name, industry, website, location, size)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [userId, company_name || name, industry || null, website || null, location || null, size || null]
      );
    } else {
      run(
        `INSERT INTO candidates (user_id, full_name, location) VALUES (?, ?, ?)`,
        [userId, name, location || null]
      );
    }

    const token = signToken(userId);
    return res.status(201).json({ token, role, message: "Registration successful" });
  }
);

// ── POST /api/auth/login ──────────────────────────────────────────────────────
router.post("/login",
  body("email").isEmail().normalizeEmail(),
  body("password").notEmpty(),
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(422).json({ errors: errors.array() });

    const { email, password } = req.body;
    const user = get("SELECT * FROM users WHERE email = ?", [email]);

    if (!user || !user.is_active)
      return res.status(401).json({ error: "Invalid credentials" });

    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) return res.status(401).json({ error: "Invalid credentials" });

    const token = signToken(user.id);
    return res.json({ token, role: user.role, userId: user.id });
  }
);

// ── GET /api/auth/me ──────────────────────────────────────────────────────────
router.get("/me", authenticate, (req, res) => {
  const { password_hash, ...safeUser } = req.user;

  let profile = null;
  if (req.user.role === "employer") {
    profile = get("SELECT * FROM employers WHERE user_id = ?", [req.user.id]);
  } else if (req.user.role === "candidate") {
    profile = get("SELECT * FROM candidates WHERE user_id = ?", [req.user.id]);
    if (profile) profile.skills = safeParseJSON(profile.skills);
  }

  return res.json({ user: safeUser, profile });
});

// ── PATCH /api/auth/password ──────────────────────────────────────────────────
router.patch("/password", authenticate,
  body("current_password").notEmpty(),
  body("new_password").isLength({ min: 6 }),
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(422).json({ errors: errors.array() });

    const { current_password, new_password } = req.body;
    const user = get("SELECT * FROM users WHERE id = ?", [req.user.id]);

    const valid = await bcrypt.compare(current_password, user.password_hash);
    if (!valid) return res.status(400).json({ error: "Current password is incorrect" });

    const hash = await bcrypt.hash(new_password, 12);
    run("UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?", [hash, req.user.id]);
    return res.json({ message: "Password updated successfully" });
  }
);

function safeParseJSON(v) {
  try { return v ? JSON.parse(v) : []; } catch { return []; }
}

module.exports = router;
