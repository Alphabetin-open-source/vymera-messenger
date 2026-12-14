const sqlite3 = require('sqlite3').verbose();
const path = require('path');
require('dotenv').config();

const dbPath = path.join(__dirname, '..', '..', 'vymera.db');
const db = new sqlite3.Database(dbPath);

// Translate MySQL-specific syntax to SQLite
const translate = (query) => {
  if (typeof query !== 'string') return query;
  let q = query;

  // DATE_ADD(expr, INTERVAL n UNIT) / DATE_SUB(expr, INTERVAL n UNIT)
  const intervalFn = (sign) => (m, expr, n, unit) => {
    const u = unit.toLowerCase();
    const amount = u === 'week' ? n * 7 : n;
    const sqliteUnit = u === 'week' ? 'days' : `${u}s`;
    return `datetime(${expr.trim()}, '${sign}${amount} ${sqliteUnit}')`;
  };
  q = q.replace(/\bDATE_ADD\(\s*([^,]+?)\s*,\s*INTERVAL\s+(\d+)\s+(DAY|HOUR|MINUTE|SECOND|WEEK|MONTH|YEAR)\s*\)/gi, intervalFn('+'));
  q = q.replace(/\bDATE_SUB\(\s*([^,]+?)\s*,\s*INTERVAL\s+(\d+)\s+(DAY|HOUR|MINUTE|SECOND|WEEK|MONTH|YEAR)\s*\)/gi, intervalFn('-'));

  // NOW() -> datetime('now')
  q = q.replace(/\bNOW\(\)/gi, "datetime('now')");

  // CURDATE() -> date('now')
  q = q.replace(/\bCURDATE\(\)/gi, "date('now')");

  // UNIX_TIMESTAMP() -> unix epoch seconds
  q = q.replace(/\bUNIX_TIMESTAMP\(\)/gi, "strftime('%s','now')");

  // FIND_IN_SET(needle, csvCol) -> position in comma-separated list (0 if not found)
  q = q.replace(/\bFIND_IN_SET\(\s*([^,]+?)\s*,\s*([^)]+?)\s*\)/gi,
    (m, needle, list) => `INSTR(',' || ${list.trim()} || ',', ',' || ${needle.trim()} || ',')`);

  // INSERT IGNORE INTO -> INSERT OR IGNORE INTO
  q = q.replace(/\bINSERT\s+IGNORE\s+INTO\b/gi, 'INSERT OR IGNORE INTO');

  // ON DUPLICATE KEY UPDATE col = VALUES(col), ... -> ON CONFLICT(id) DO UPDATE SET col = excluded.col, ...
  q = q.replace(/\bON\s+DUPLICATE\s+KEY\s+UPDATE\s+(.+)$/is, (m, assignments) => {
    const sets = assignments.replace(/\bVALUES\s*\(\s*([A-Za-z0-9_]+)\s*\)/gi, 'excluded.$1');
    return `ON CONFLICT(id) DO UPDATE SET ${sets}`;
  });

  return q;
};

const run = (query, params = []) => {
  return new Promise((resolve, reject) => {
    db.run(query, params, function (err) {
      if (err) reject(err);
      else resolve({ insertId: this.lastID, affectedRows: this.changes });
    });
  });
};

const all = (query, params = []) => {
  return new Promise((resolve, reject) => {
    db.all(query, params, (err, rows) => {
      if (err) reject(err);
      else resolve(rows);
    });
  });
};

const exec = async (query, params) => {
  const q = translate(query);
  const stmt = q.trim().split(/\s+/)[0].toUpperCase();
  if (stmt === 'SELECT' || stmt === 'PRAGMA' || stmt === 'WITH') {
    return [await all(q, params)];
  }
  return [await run(q, params)];
};

// Convert SQLite to MySQL-like API for compatibility
const pool = {
  execute: (query, params) => exec(query, params),
  query: (query, params) => exec(query, params),
  getConnection: () => {
    return Promise.resolve({
      query: (sql, params, callback) => {
        const p = exec(sql, params);
        if (callback) {
          p.then(([rows]) => callback(null, rows)).catch((err) => callback(err));
          return undefined;
        }
        return p;
      },
      execute: (sql, params, callback) => {
        const p = exec(sql, params);
        if (callback) {
          p.then(([rows]) => callback(null, rows)).catch((err) => callback(err));
          return undefined;
        }
        return p;
      },
      release: () => {},
      end: () => {},
    });
  },
};

module.exports = pool;
