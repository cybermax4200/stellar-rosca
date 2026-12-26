const { scValToNative } = require("@stellar/stellar-sdk");
const soroban = require("./soroban");
const store = require("./store");

/**
 * Polls Soroban RPC `getEvents` for the configured ROSCA contract and reconciles
 * on-chain events into SQLite so backend state stays aligned with chain truth.
 */
async function syncContractEvents({ startLedger, limit = 100 } = {}) {
  if (!soroban.isContractConfigured()) {
    return { synced: 0, reason: "Contract not configured" };
  }

  const server = soroban.getSorobanServer();
  const contractId = process.env.CONTRACT_ID;

  let fromLedger = startLedger;
  if (!fromLedger) {
    const latest = await server.getLatestLedger();
    fromLedger = Math.max(1, latest.sequence - 200);
  }

  const response = await server.getEvents({
    startLedger: fromLedger,
    filters: [{ type: "contract", contractIds: [contractId] }],
    limit,
  });

  const events = response?.events || [];
  let applied = 0;

  for (const ev of events) {
    try {
      const topics = (ev.topic || []).map((t) => scValToNative(t));
      const eventName = topics[0];
      const contractGroupId = Number(topics[1]);
      if (!eventName || Number.isNaN(contractGroupId)) continue;

      const group = store
        .listGroups((g) => Number(g.contractGroupId) === contractGroupId)[0];
      if (!group) continue;

      const value = ev.value ? scValToNative(ev.value) : null;

      if (eventName === "Paused") {
        group.status = "paused";
        store.saveGroup(group);
        applied += 1;
      } else if (eventName === "Unpaused") {
        group.status = "active";
        store.saveGroup(group);
        applied += 1;
      } else if (eventName === "Contrib" && Array.isArray(value)) {
        const [memberAddr] = value;
        const cycle = group.currentCycle;
        if (!group.contributions) group.contributions = {};
        if (!Array.isArray(group.contributions[cycle])) {
          group.contributions[cycle] = [];
        }
        if (!group.contributions[cycle].includes(memberAddr)) {
          group.contributions[cycle].push(memberAddr);
          store.saveGroup(group);
          applied += 1;
        }
      } else if (eventName === "Slashed" && Array.isArray(value)) {
        const [defaulter] = value;
        const cycle = group.currentCycle;
        if (!group.contributions) group.contributions = {};
        if (!Array.isArray(group.contributions[cycle])) {
          group.contributions[cycle] = [];
        }
        if (!group.contributions[cycle].includes(defaulter)) {
          group.contributions[cycle].push(defaulter);
          store.saveGroup(group);
          applied += 1;
        }
      } else if (eventName === "Payout" && Array.isArray(value)) {
        const [recipient] = value;
        if (!Array.isArray(group.receivedMembers)) group.receivedMembers = [];
        if (!group.receivedMembers.includes(recipient)) {
          group.receivedMembers.push(recipient);
        }
        group.recipientQueue = (group.recipientQueue || []).slice(1);
        group.currentCycle += 1;
        if (
          group.currentCycle > (group.totalCycles || group.members.length) ||
          group.recipientQueue.length === 0
        ) {
          group.status = "completed";
        }
        store.saveGroup(group);
        applied += 1;
      } else if (eventName === "Refunded") {
        if (!group.contributions) group.contributions = {};
        group.contributions[group.currentCycle] = [];
        store.saveGroup(group);
        applied += 1;
      } else if (eventName === "Evicted" && Array.isArray(value)) {
        const [defaulter] = value;
        group.members = (group.members || []).filter((m) => m !== defaulter);
        group.recipientQueue = (group.recipientQueue || []).filter((m) => m !== defaulter);
        group.totalCycles = group.members.length;
        if (group.members.length < 2 || group.currentCycle > group.totalCycles) {
          group.status = "completed";
        }
        store.saveGroup(group);
        applied += 1;
      } else if (eventName === "Replaced" && Array.isArray(value)) {
        const [defaulter, replacement] = value;
        group.members = (group.members || []).map((m) => (m === defaulter ? replacement : m));
        group.recipientQueue = (group.recipientQueue || []).map((m) =>
          m === defaulter ? replacement : m,
        );
        store.saveGroup(group);
        applied += 1;
      }
    } catch {
      // Skip malformed/unrecognized events
    }
  }

  return {
    synced: events.length,
    applied,
    latestLedger: response?.latestLedger || null,
  };
}

module.exports = {
  syncContractEvents,
};
