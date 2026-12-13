const fs = require("fs");
const os = require("os");
const path = require("path");
const { Keypair } = require("@stellar/stellar-sdk");

jest.mock("../src/stellar", () => ({
  createMultisigAccount: jest.fn(),
  initStellarServer: jest.fn(),
  getNetworkPassphrase: jest.fn(() => "Test SDF Network ; September 2015"),
}));

const {
  createGroup,
  createGroupRecord,
  listGroups,
  getGroupStatus,
  getGroupMembers,
  addMember,
  pauseGroup,
  unpauseGroup,
  refundCycle,
  store,
} = require("../src/group");
const { createMultisigAccount } = require("../src/stellar");

describe("Group Logic & Persistence", () => {
  const adminKeypair = Keypair.random();
  const adminSecret = adminKeypair.secret();
  const adminPublicKey = adminKeypair.publicKey();
  const member1 = Keypair.random().publicKey();
  const member2 = Keypair.random().publicKey();
  const member3 = Keypair.random().publicKey();

  beforeEach(() => {
    jest.clearAllMocks();
    delete process.env.DB_PATH;
    store.clear();
  });

  test("creates a group with majority threshold (2 of 3)", async () => {
    createMultisigAccount.mockResolvedValue({
      groupAccountPublicKey: Keypair.random().publicKey(),
      groupAccountSecretKey: Keypair.random().secret(),
    });

    const members = [member1, member2, member3];
    const group = await createGroup(adminSecret, members, 10_000_000, 7);

    expect(group).toHaveProperty("id");
    expect(group.admin).toBe(adminPublicKey);
    expect(group.members).toEqual(members);
    expect(group.totalCycles).toBe(3);
    expect(group.status).toBe("active");
    expect(createMultisigAccount).toHaveBeenCalledWith(
      expect.any(Object),
      members,
      2, // Math.floor(3 / 2) + 1
    );
  });

  test("rejects fewer than 2 members, duplicates, invalid keys, and non-positive numbers", async () => {
    await expect(createGroup(adminSecret, [member1], 100, 7)).rejects.toThrow(
      "at least 2 members",
    );
    await expect(
      createGroup(adminSecret, [member1, member1], 100, 7),
    ).rejects.toThrow("Duplicate member");
    await expect(
      createGroup(adminSecret, [member1, "INVALID_KEY"], 100, 7),
    ).rejects.toThrow("Invalid Stellar public key");
    await expect(
      createGroup(adminSecret, [member1, member2], 0, 7),
    ).rejects.toThrow("Contribution amount must be greater than zero");
    await expect(
      createGroup(adminSecret, [member1, member2], 100, 0),
    ).rejects.toThrow("Cycle duration must be greater than zero");
  });

  test("listGroups, getGroupStatus, getGroupMembers, and addMember work properly", async () => {
    createMultisigAccount.mockResolvedValue({
      groupAccountPublicKey: Keypair.random().publicKey(),
      groupAccountSecretKey: Keypair.random().secret(),
    });

    const group = await createGroup(adminSecret, [member1, member2], 10_000_000, 7);

    expect(listGroups()).toHaveLength(1);
    expect(listGroups(member1)).toHaveLength(1);
    expect(listGroups(member3)).toHaveLength(0);

    await addMember(group.id, member3);
    const status = await getGroupStatus(group.id);
    expect(status.members).toHaveLength(3);
    expect(status.totalCycles).toBe(3);
    expect(status.allContributed).toBe(false);
    expect(status.nextPayoutDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    const membersInfo = await getGroupMembers(group.id);
    expect(membersInfo.totalMembers).toBe(3);
    expect(membersInfo.members.filter((m) => m.isCurrentRecipient)).toHaveLength(1);
  });

  test("persists groups to disk and reloads cleanly", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "rosca-store-"));
    const dbFile = path.join(tmpDir, "rosca.json");
    process.env.DB_PATH = dbFile;
    store.reload();

    createMultisigAccount.mockResolvedValue({
      groupAccountPublicKey: Keypair.random().publicKey(),
      groupAccountSecretKey: Keypair.random().secret(),
    });

    const created = await createGroup(adminSecret, [member1, member2], 5_000_000, 14);
    expect(fs.existsSync(dbFile)).toBe(true);

    // Clear in-memory map without touching disk, then reload from disk
    store.groups.clear();
    expect(store.getGroup(created.id)).toBeNull();

    store.reload();
    const reloaded = store.getGroup(created.id);
    expect(reloaded).not.toBeNull();
    expect(reloaded.id).toBe(created.id);
    expect(reloaded.contributionAmount).toBe(5_000_000);

    delete process.env.DB_PATH;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  test("pauseGroup, unpauseGroup, and refundCycle enforce admin auth, state, and deadline", async () => {
    const group = await createGroupRecord({
      adminPublicKey,
      members: [member1, member2],
      contributionAmount: 10_000_000,
      cycleDurationDays: 7,
    });

    // Non-admin cannot pause
    await expect(
      pauseGroup(group.id, { adminPublicKey: member1 }),
    ).rejects.toThrow("Only the group admin");

    // Admin pauses
    const paused = await pauseGroup(group.id, { adminPublicKey });
    expect(paused.success).toBe(true);
    expect(paused.groupStatus.status).toBe("paused");

    // Double pause fails
    await expect(
      pauseGroup(group.id, { adminPublicKey }),
    ).rejects.toThrow("already paused");

    // Admin unpauses
    const unpaused = await unpauseGroup(group.id, { adminPublicKey });
    expect(unpaused.success).toBe(true);
    expect(unpaused.groupStatus.status).toBe("active");

    // Unpause when active fails
    await expect(
      unpauseGroup(group.id, { adminPublicKey }),
    ).rejects.toThrow("not paused");

    // Simulate a contribution and check refund before vs after deadline
    const saved = store.getGroup(group.id);
    saved.contributions[1] = [member1];
    store.saveGroup(saved);

    const statusBefore = await getGroupStatus(group.id);
    expect(statusBefore.isCycleOverdue).toBe(false);

    await expect(
      refundCycle(group.id, { adminPublicKey, now: saved.cycleStartedAt + 1000 }),
    ).rejects.toThrow("Cycle deadline has not passed");

    const afterDeadline = saved.cycleStartedAt + 7 * 86_400_000;
    const refunded = await refundCycle(group.id, {
      adminPublicKey,
      now: afterDeadline,
    });
    expect(refunded.success).toBe(true);
    expect(refunded.refundedMembers).toEqual([member1]);
    expect(refunded.refundedAmount).toBe(10_000_000);

    const statusAfter = await getGroupStatus(group.id);
    expect(statusAfter.contributedThisCycle).toEqual([]);
  });
});
