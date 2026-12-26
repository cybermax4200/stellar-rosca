const { scValToNative } = require("@stellar/stellar-sdk");
const soroban = require("./soroban");
const store = require("./store");

/**
 * Polls Soroban RPC `getEvents` for the configured ROSCA contract and reconciles
 * on-chain events into the local store so off-chain views stay in sync with chain truth.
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
