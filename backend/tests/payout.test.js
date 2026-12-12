const { Keypair } = require("@stellar/stellar-sdk");
const { triggerPayout } = require("../src/payout");
const store = require("../src/store");

describe("triggerPayout()", () => {
  const m1 = Keypair.random().publicKey();
  const m2 = Keypair.random().publicKey();

  beforeEach(() => {
    store.clear();
  });

  function seedActiveGroup(contributed = []) {
    const id = "payout-group-1";
    store.saveGroup({
      id,
      admin: m1,
      members: [m1, m2],
      contributionAmount: 10_000_000,
      cycleDurationDays: 7,
      currentCycle: 1,
      totalCycles: 2,
      recipientQueue: [m1, m2],
      groupAccountPublicKey: Keypair.random().publicKey(),
      contributions: { 1: contributed },
      receivedMembers: [],
      transactions: [],
      cycleStartedAt: Date.now(),
      createdAt: Date.now(),
      status: "active",
    });
    return id;
  }

  test("rejects payout when not all members have contributed", async () => {
    const id = seedActiveGroup([m1]);
    await expect(triggerPayout(id)).rejects.toThrow("Not all members");
  });

  test("executes payout through all cycles until group is completed", async () => {
    const id = seedActiveGroup([m1, m2]);

    // Cycle 1 payout -> m1
    const res1 = await triggerPayout(id);
    expect(res1.success).toBe(true);
    expect(res1.recipient).toBe(m1);
    expect(res1.amount).toBe(20_000_000);
    expect(res1.cycle).toBe(1);
    expect(res1.groupStatus.currentCycle).toBe(2);
    expect(res1.groupStatus.status).toBe("active");
    expect(res1.groupStatus.nextRecipient).toBe(m2);

    // Cycle 2 contributions
    const group = store.getGroup(id);
    group.contributions[2] = [m1, m2];
    store.saveGroup(group);

    // Cycle 2 payout -> m2, group completes
    const res2 = await triggerPayout(id);
    expect(res2.success).toBe(true);
    expect(res2.recipient).toBe(m2);
    expect(res2.groupStatus.status).toBe("completed");
    expect(res2.groupStatus.receivedMembers).toEqual([m1, m2]);

    // Subsequent payout on completed group fails
    await expect(triggerPayout(id)).rejects.toThrow("not active");
  });
});
