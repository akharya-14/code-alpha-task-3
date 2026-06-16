"use strict";

const router = require("express").Router();
const { query, run, get } = require("../config/db");
const { authenticate } = require("../middleware/auth");

// ── GET /api/notifications ────────────────────────────────────────────────────
router.get("/", authenticate, (req, res) => {
  const { unread_only, page = 1, limit = 20 } = req.query;
  const conditions = ["user_id = ?"];
  const params     = [req.user.id];

  if (unread_only === "true") { conditions.push("is_read = 0"); }

  const WHERE   = conditions.join(" AND ");
  const pg      = Math.max(1, parseInt(page));
  const lim     = Math.min(50, parseInt(limit));
  const off     = (pg - 1) * lim;

  const total   = get(`SELECT COUNT(*) AS n FROM notifications WHERE ${WHERE}`, params)?.n || 0;
  const unread  = get("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND is_read = 0", [req.user.id])?.n || 0;
  const items   = query(
    `SELECT * FROM notifications WHERE ${WHERE} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
    [...params, lim, off]
  ).map(n => ({ ...n, meta: safeJSON(n.meta), is_read: !!n.is_read }));

  return res.json({ page: pg, limit: lim, total, unread_count: unread, items });
});

// ── PATCH /api/notifications/:id/read ────────────────────────────────────────
router.patch("/:id/read", authenticate, (req, res) => {
  const notif = get("SELECT id FROM notifications WHERE id = ? AND user_id = ?", [req.params.id, req.user.id]);
  if (!notif) return res.status(404).json({ error: "Notification not found" });
  run("UPDATE notifications SET is_read = 1 WHERE id = ?", [notif.id]);
  return res.json({ message: "Marked as read" });
});

// ── PATCH /api/notifications/read-all ────────────────────────────────────────
router.patch("/read-all", authenticate, (req, res) => {
  run("UPDATE notifications SET is_read = 1 WHERE user_id = ?", [req.user.id]);
  return res.json({ message: "All notifications marked as read" });
});

// ── DELETE /api/notifications/:id ────────────────────────────────────────────
router.delete("/:id", authenticate, (req, res) => {
  run("DELETE FROM notifications WHERE id = ? AND user_id = ?", [req.params.id, req.user.id]);
  return res.json({ message: "Notification deleted" });
});

function safeJSON(v) { try { return v ? JSON.parse(v) : null; } catch { return null; } }

module.exports = router;
