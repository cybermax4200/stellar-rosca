const fs = require("fs");
const path = require("path");

const DEFAULT_DB_PATH = path.join(__dirname, "..", "data", "rosca.json");

/**
 * Resolves the database file path or returns null for in-memory mode.
 */
function resolveDbPath() {
  if (process.env.DB_PATH === ":memory:") {
    return null;
  }
  if (process.env.DB_PATH) {
    return process.env.DB_PATH;
  }
  if (process.env.NODE_ENV === "test") {
    return null;
  }
  return DEFAULT_DB_PATH;
}

class JsonStore {
  constructor() {
    this.groups = new Map();
    this.reload();
  }

  /**
   * Loads groups from disk (if persistent mode is active).
   */
  reload() {
    const dbPath = resolveDbPath();
    this.groups = new Map();
    if (!dbPath) return;

    try {
      if (fs.existsSync(dbPath)) {
        const raw = fs.readFileSync(dbPath, "utf8");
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

  /**
   * Persists current store state atomically to disk.
   */
  _persist() {
    const dbPath = resolveDbPath();
    if (!dbPath) return;

    const dir = path.dirname(dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    const payload = {
      groups: Object.fromEntries(this.groups.entries()),
      updatedAt: Date.now(),
    };

    const tmpPath = `${dbPath}.${process.pid}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), "utf8");
    fs.renameSync(tmpPath, dbPath);
  }

  getGroup(id) {
    return this.groups.get(id) || null;
  }

  saveGroup(group) {
    this.groups.set(group.id, group);
    this._persist();
    return group;
  }

  listGroups(filterFn) {
    const all = Array.from(this.groups.values());
    return typeof filterFn === "function" ? all.filter(filterFn) : all;
  }

  deleteGroup(id) {
    const deleted = this.groups.delete(id);
    if (deleted) {
      this._persist();
    }
    return deleted;
  }

  recordTransaction(groupId, txRecord) {
    const group = this.groups.get(groupId);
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
    this._persist();
    return entry;
  }

  getTransactions(groupId) {
    const group = this.groups.get(groupId);
    if (!group) {
      throw new Error(`Group not found: ${groupId}`);
    }
    return Array.isArray(group.transactions) ? [...group.transactions] : [];
  }

  clear() {
    this.groups.clear();
    this._persist();
  }
}

module.exports = new JsonStore();
module.exports.JsonStore = JsonStore;
