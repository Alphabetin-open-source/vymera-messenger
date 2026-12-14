const Database = require('sqlite3').verbose();
const { open } = require('sqlite');
require('dotenv').config();

// SQLite connection for local development
let db;

async function getSQLiteConnection() {
  if (!db) {
    db = await open({
      filename: './dev.db',
      driver: sqlite3.Database
    });
  }
  return db;
}

// MySQL pool for production
const mysql = require('mysql2/promise');
const mysqlPool = mysql.createPool({
  host: process.env.MYSQL_HOST || 'localhost',
  port: process.env.MYSQL_PORT || 3306,
  user: process.env.MYSQL_USER || 'root',
  password: process.env.MYSQL_PASSWORD || '',
  database: process.env.MYSQL_DATABASE || 'vymera',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  enableKeepAlive: true,
  keepAliveInitialDelay: 0
});

// Use SQLite for local development, MySQL for production
const pool = process.env.NODE_ENV === 'production' ? mysqlPool : {
  execute: async (query, params) => {
    const sqlite = await getSQLiteConnection();
    // Convert MySQL syntax to SQLite
    let sqliteQuery = query.replace(/`/g, '"').replace(/NOW\(\)/g, "datetime('now')");
    
    if (query.trim().toLowerCase().startsWith('select')) {
      const result = await sqlite.all(sqliteQuery, params);
      return [result];
    } else if (query.trim().toLowerCase().startsWith('insert')) {
      const result = await sqlite.run(sqliteQuery, params);
      return [{ insertId: result.lastID }];
    } else {
      const result = await sqlite.run(sqliteQuery, params);
      return [{ affectedRows: result.changes }];
    }
  },
  getConnection: async () => {
    return {
      execute: async (query, params) => {
        const sqlite = await getSQLiteConnection();
        let sqliteQuery = query.replace(/`/g, '"').replace(/NOW\(\)/g, "datetime('now')");
        
        if (query.trim().toLowerCase().startsWith('select')) {
          const result = await sqlite.all(sqliteQuery, params);
          return [result];
        } else if (query.trim().toLowerCase().startsWith('insert')) {
          const result = await sqlite.run(sqliteQuery, params);
          return [{ insertId: result.lastID }];
        } else {
          const result = await sqlite.run(sqliteQuery, params);
          return [{ affectedRows: result.changes }];
        }
      },
      release: () => {}
    };
  }
};

module.exports = pool;
