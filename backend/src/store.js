const fs = require("fs");
const path = require("path");

let DatabaseSync = null;
try {
  ({ DatabaseSync } = require("node:sqlite"));
} catch {
  // Fallback to in-memory / atomic JSON persistence on Node <22.5 or Jest runtimes
  DatabaseSync = null;
}

const DEFAULT_DB_PATH = path.join(__dirname, "..", "data", "rosca.db");
const DEFAULT_JSON_PATH = path.join(__dirname, "..", "data", "rosca.json");

function isMemoryMode() {
  if (process.env.DB_PATH === ":memory:") return true;
  if (process.env.DB_PATH) return false;
  return process.env.NODE_ENV === "test";
}

function resolveSqlitePath() {
  if (isMemoryMode()) return ":memory:";
  return process.env.DB_PATH || DEFAULT_DB_PATH;
}

function resolveJsonPath() {
  if (isMemoryMode()) return null;
  return process.env.DB_PATH || DEFAULT_JSON_PATH;
}

class SqliteStore {
  constructor() {
    this.db = null;
    this.groups = new Map();
    this.reload();
  }

  reload() {
    if (this.db) {
      try {
        this.db.close();
      } catch {
        // Ignore close errors
      }
      this.db = null;
    }

    if (DatabaseSync) {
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
      return;
    }

    // Fallback: in-memory Map + optional atomic JSON file
    this.groups = new Map();
    const jsonPath = resolveJsonPath();
    if (!jsonPath) return;
    try {
      if (fs.existsSync(jsonPath)) {
        const raw = fs.readFileSync(jsonPath, "utf8");
        if (raw.trim()) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed.groups === "object") {
            for (const [id, group] of Object.entries(parsed.groups)) {
              this.groups.set(id, group);
            }
          }
        }
      }
    } catch (err) {
      console.error("Failed to load store from disk:", err.message);
    }
  }

  _persistJson() {
    const jsonPath = resolveJsonPath();
    if (!jsonPath) return;
    const dir = path.dirname(jsonPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const payload = {
      groups: Object.fromEntries(this.groups.entries()),
      updatedAt: Date.now(),
    };
    const tmpPath = `${jsonPath}.${process.pid}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), "utf8");
    fs.renameSync(tmpPath, jsonPath);
  }

  getGroup(id) {
    if (this.db) {
      const row = this.db
        .prepare("SELECT data FROM groups WHERE id = ?")
        .get(id);
      return row ? JSON.parse(row.data) : null;
    }
    return this.groups.get(id) || null;
  }

  saveGroup(group) {
    if (this.db) {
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
    this.groups.set(group.id, group);
    this._persistJson();
    return group;
  }

  listGroups(filterFn) {
    let all;
    if (this.db) {
      const rows = this.db
        .prepare("SELECT data FROM groups ORDER BY updated_at DESC")
        .all();
      all = rows.map((r) => JSON.parse(r.data));
    } else {
      all = Array.from(this.groups.values());
    }
    return typeof filterFn === "function" ? all.filter(filterFn) : all;
  }

  deleteGroup(id) {
    if (this.db) {
      const res = this.db.prepare("DELETE FROM groups WHERE id = ?").run(id);
      return res.changes > 0;
    }
    const deleted = this.groups.delete(id);
    if (deleted) this._persistJson();
    return deleted;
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
    if (this.db) {
      this.db.exec("DELETE FROM groups");
      return;
    }
    this.groups.clear();
    this._persistJson();
  }
}

module.exports = new SqliteStore();
module.exports.SqliteStore = SqliteStore;
module.exports.JsonStore = SqliteStore;
