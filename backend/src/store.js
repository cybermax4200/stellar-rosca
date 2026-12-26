const fs = require("fs");
const path = require("path");
const { DatabaseSync } = require("node:sqlite");

const DEFAULT_DB_PATH = path.join(__dirname, "..", "data", "rosca.db");

function resolveSqlitePath() {
  if (process.env.DB_PATH === ":memory:" || process.env.NODE_ENV === "test") {
    return ":memory:";
  }
  return process.env.DB_PATH || DEFAULT_DB_PATH;
}

class SqliteStore {
  constructor() {
    this.db = null;
    this.reload();
  }

  reload() {
    if (this.db) {
      try {
        this.db.close();
      } catch {
        // Ignore close errors
      }
    }
    const dbPath = resolveSqlitePath();
    if (dbPath !== ":memory:") {
      const dir = path.dirname(dbPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS groups (
        id TEXT PRIMARY KEY,
        contract_group_id INTEGER,
        data TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_groups_contract_id ON groups(contract_group_id);
    `);
  }

  getGroup(id) {
    const row = this.db
      .prepare("SELECT data FROM groups WHERE id = ?")
      .get(id);
    return row ? JSON.parse(row.data) : null;
  }

  saveGroup(group) {
    const now = Date.now();
    const contractGroupId =
      group.contractGroupId !== undefined && group.contractGroupId !== null
        ? Number(group.contractGroupId)
        : null;
    this.db
      .prepare(
        `INSERT INTO groups (id, contract_group_id, data, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           contract_group_id = excluded.contract_group_id,
           data = excluded.data,
           updated_at = excluded.updated_at`,
      )
      .run(group.id, contractGroupId, JSON.stringify(group), now);
    return group;
  }

  listGroups(filterFn) {
    const rows = this.db
      .prepare("SELECT data FROM groups ORDER BY updated_at DESC")
      .all();
    const all = rows.map((r) => JSON.parse(r.data));
    return typeof filterFn === "function" ? all.filter(filterFn) : all;
  }

  deleteGroup(id) {
    const res = this.db.prepare("DELETE FROM groups WHERE id = ?").run(id);
    return res.changes > 0;
  }

  recordTransaction(groupId, txRecord) {
    const group = this.getGroup(groupId);
    if (!group) {
      throw new Error(`Group not found: ${groupId}`);
    }
    if (!Array.isArray(group.transactions)) {
      group.transactions = [];
    }
    const entry = {
      ...txRecord,
      timestamp: txRecord.timestamp || Date.now(),
    };
    group.transactions.push(entry);
    this.saveGroup(group);
    return entry;
  }

  getTransactions(groupId) {
    const group = this.getGroup(groupId);
    if (!group) {
      throw new Error(`Group not found: ${groupId}`);
    }
    return Array.isArray(group.transactions) ? [...group.transactions] : [];
  }

  clear() {
    this.db.exec("DELETE FROM groups");
  }
}

module.exports = new SqliteStore();
module.exports.SqliteStore = SqliteStore;
module.exports.JsonStore = SqliteStore;
