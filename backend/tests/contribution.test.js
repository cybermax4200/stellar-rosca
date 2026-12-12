const { Keypair } = require("@stellar/stellar-sdk");

jest.mock("../src/stellar", () => ({
  initStellarServer: jest.fn(() => ({
    loadAccount: jest.fn(async (publicKey) => ({
      id: publicKey,
      sequence: "1000",
      incrementSequenceNumber: jest.fn(),
      sequenceNumber: jest.fn(() => "1000"),
      accountId: jest.fn(() => publicKey),
    })),
    fetchBaseFee: jest.fn(async () => 100),
    submitTransaction: jest.fn(async () => ({ hash: "mock-tx-hash-abc123" })),
  })),
  getNetworkPassphrase: jest.fn(() => "Test SDF Network ; September 2015"),
  buildPaymentXdr: jest.fn(),
  submitHorizonSignedXdr: jest.fn(),
}));

jest.mock("@stellar/stellar-sdk", () => {
  const actual = jest.requireActual("@stellar/stellar-sdk");
  return {
    ...actual,
    TransactionBuilder: jest.fn().mockImplementation(() => ({
      addOperation: jest.fn().mockReturnThis(),
      addMemo: jest.fn().mockReturnThis(),
      setTimeout: jest.fn().mockReturnThis(),
      build: jest.fn().mockReturnValue({
        sign: jest.fn(),
      }),
    })),
    Operation: {
      ...actual.Operation,
      payment: jest.fn().mockReturnValue({ type: "payment" }),
    },
    Memo: {
      ...actual.Memo,
      text: jest.fn().mockReturnValue({ type: "text", value: "mocked" }),
    },
  };
});

const {
  recordContribution,
  checkAllContributed,
} = require("../src/contribution");
const store = require("../src/store");

function seedGroup(memberPublicKeys, overrides = {}) {
  const groupId = "test-group-" + Date.now() + "-" + Math.random();
  const group = {
    id: groupId,
    admin: Keypair.random().publicKey(),
    members: memberPublicKeys,
    contributionAmount: 10_000_000,
    cycleDurationDays: 7,
    currentCycle: 1,
    totalCycles: memberPublicKeys.length,
    recipientQueue: [...memberPublicKeys],
    groupAccountPublicKey: Keypair.random().publicKey(),
    createdAt: Date.now(),
    cycleStartedAt: Date.now(),
    status: "active",
    contributions: {},
    receivedMembers: [],
    transactions: [],
    ...overrides,
  };
  store.saveGroup(group);
  return groupId;
}

describe("recordContribution()", () => {
  const member1 = Keypair.random();
  const member2 = Keypair.random();

  beforeEach(() => {
    jest.clearAllMocks();
    store.clear();
  });

  test("valid contribution returns txHash and updates state", async () => {
    const groupId = seedGroup([member1.publicKey(), member2.publicKey()]);

    const result = await recordContribution(
      groupId,
      member1.secret(),
      10_000_000,
    );

    expect(result).toHaveProperty("txHash", "mock-tx-hash-abc123");
    expect(result.groupStatus.contributedThisCycle).toContain(member1.publicKey());
    expect(result.groupStatus.allContributed).toBe(false);
  });

  test("throws if member is not in the group", async () => {
    const outsider = Keypair.random();
    const groupId = seedGroup([member1.publicKey(), member2.publicKey()]);

    await expect(
      recordContribution(groupId, outsider.secret(), 10_000_000),
    ).rejects.toThrow("not part of group");
  });

  test("throws if member has already contributed in the current cycle", async () => {
    const groupId = seedGroup([member1.publicKey(), member2.publicKey()]);

    await recordContribution(groupId, member1.secret(), 10_000_000);
    await expect(
      recordContribution(groupId, member1.secret(), 10_000_000),
    ).rejects.toThrow("already contributed");
  });

  test("throws if contribution amount does not match group contributionAmount", async () => {
    const groupId = seedGroup([member1.publicKey(), member2.publicKey()]);

    await expect(
      recordContribution(groupId, member1.secret(), 5_000_000),
    ).rejects.toThrow("must equal");
  });

  test("throws if group is already completed", async () => {
    const groupId = seedGroup([member1.publicKey(), member2.publicKey()], {
      status: "completed",
    });

    await expect(
      recordContribution(groupId, member1.secret(), 10_000_000),
    ).rejects.toThrow("not active");
  });

  test("allContributed is true after all members contribute", async () => {
    const groupId = seedGroup([member1.publicKey(), member2.publicKey()]);

    const result1 = await recordContribution(
      groupId,
      member1.secret(),
      10_000_000,
    );
    expect(result1.groupStatus.allContributed).toBe(false);

    const result2 = await recordContribution(
      groupId,
      member2.secret(),
      10_000_000,
    );
    expect(result2.groupStatus.allContributed).toBe(true);
  });
});

describe("checkAllContributed()", () => {
  const member1 = Keypair.random();
  const member2 = Keypair.random();

  beforeEach(() => {
    store.clear();
  });

  test("returns false when no contributions exist", () => {
    const groupId = seedGroup([member1.publicKey(), member2.publicKey()]);
    expect(checkAllContributed(groupId)).toBe(false);
  });

  test("throws if group does not exist", () => {
    expect(() => checkAllContributed("nonexistent-id")).toThrow(
      "Group not found",
    );
  });
});
