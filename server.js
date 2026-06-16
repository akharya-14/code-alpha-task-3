"use strict";

require("dotenv").config();

const express = require("express");
const cors    = require("cors");
const path    = require("path");
const { init } = require("./config/db");

const app  = express();
const PORT = process.env.PORT || 4000;
const BASE = process.env.BASE_URL || `http://localhost:${PORT}`;

// ── Middleware ────────────────────────────────────────────────────────────────
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Serve uploaded resumes (authenticated in production — public for demo)
app.use("/uploads", express.static(path.join(__dirname, "uploads")));

// ── API Routes ────────────────────────────────────────────────────────────────
app.use("/api/auth",          require("./routes/auth"));
app.use("/api/jobs",          require("./routes/jobs"));
app.use("/api/candidates",    require("./routes/candidates"));
app.use("/api/employers",     require("./routes/employers"));
app.use("/api/applications",  require("./routes/applications"));
app.use("/api/notifications", require("./routes/notifications"));
app.use("/api/admin",         require("./routes/admin"));

// ── Health check ──────────────────────────────────────────────────────────────
app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", timestamp: new Date().toISOString(), version: "1.0.0" });
});

// ── Root: API directory ───────────────────────────────────────────────────────
app.get("/", (_req, res) => {
  res.json({
    name: "Job Board Platform API",
    version: "1.0.0",
    base: BASE,
    endpoints: {
      auth:          "/api/auth",
      jobs:          "/api/jobs",
      candidates:    "/api/candidates",
      employers:     "/api/employers",
      applications:  "/api/applications",
      notifications: "/api/notifications",
      admin:         "/api/admin",
      health:        "/api/health",
    }
  });
});

// ── 404 ───────────────────────────────────────────────────────────────────────
app.use((req, res) => {
  res.status(404).json({ error: `Route ${req.method} ${req.path} not found` });
});

// ── Global error handler ──────────────────────────────────────────────────────
app.use((err, _req, res, _next) => {
  if (err.code === "LIMIT_FILE_SIZE")
    return res.status(413).json({ error: `File too large. Max size: ${process.env.MAX_FILE_SIZE_MB || 5}MB` });
  console.error("Unhandled error:", err);
  res.status(500).json({ error: "Internal server error" });
});

// ── Boot ──────────────────────────────────────────────────────────────────────
init().then(() => {
  app.listen(PORT, () => {
    console.log(`
╔══════════════════════════════════════════════╗
║        🏢  Job Board Platform API            ║
╠══════════════════════════════════════════════╣
║  Server  →  ${BASE.padEnd(32)}║
║  Admin   →  POST /api/auth/login             ║
║  Docs    →  GET  /                           ║
╚══════════════════════════════════════════════╝
`);
  });
}).catch(err => {
  console.error("Failed to initialize database:", err);
  process.exit(1);
});
