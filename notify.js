"use strict";

const { run } = require("../config/db");

/**
 * Create a notification for a user.
 * @param {number} userId
 * @param {string} type   - e.g. 'application_received', 'status_changed'
 * @param {string} title
 * @param {string} message
 * @param {object} [meta] - optional JSON payload
 */
function notify(userId, type, title, message, meta = null) {
  run(
    `INSERT INTO notifications (user_id, type, title, message, meta)
     VALUES (?, ?, ?, ?, ?)`,
    [userId, type, title, message, meta ? JSON.stringify(meta) : null]
  );
}

module.exports = { notify };
