const { Keypair } = require("@stellar/stellar-sdk");

// ── Mocks ────────────────────────────────────────────────────────────────────

// Mock the Stellar server so no real network calls are made
jest.mock("../src/stellar", () => ({
  initStellarServer: jest.fn(() => ({
    loadAccount: jest.fn(async (publicKey) => ({
      id: publicKey,
      sequence: "1000",
      // Minimal account object the TransactionBuilder needs
      incrementSequenceNumber: jest.fn(),
      sequenceNumber: jest.fn(() => "1000"),
      accountId: jest.fn(() => publicKey),
    })),
    fetchBaseFee: jest.fn(async () => 100),
    submitTransaction: jest.fn(async () => ({ hash: "mock-tx-hash-abc123" })),
  })),
}));

// Mock TransactionBuilder and Operation.payment to bypass Stellar address validation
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
      // Skip real address validation in unit tests
      payment: jest.fn().mockReturnValue({ type: "payment" }),
    },
    Memo: {
      ...actual.Memo,
      text: jest.fn().mockReturnValue({ type: "text", value: "mocked" }),
    },
  };
});

// ── Helpers ──────────────────────────────────────────────────────────────────

const {
  recordContribution,
  checkAllContributed,
} = require("../src/contribution");
const groupModule = require("../src/group");

/**
 * Seeds the in-memory groups store with a test group and returns it.
 */
function seedGroup(memberPublicKeys) {
  const groupId = "test-group-" + Date.now();
  const group = {
    id: groupId,
    admin: "GADMIN",
    members: memberPublicKeys,
    contributionAmount: 10_000_000,
    cycleDurationDays: 7,
    currentCycle: 1,
    recipientQueue: [...memberPublicKeys],
    groupAccountPublicKey: "GTREASURY123",
    createdAt: Date.now(),
    status: "active",
    contributions: {},
  };
  groupModule._groups.set(groupId, group);
  return groupId;
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe("recordContribution()", () => {
  const member1 = Keypair.random();
  const member2 = Keypair.random();

  beforeEach(() => {
    jest.clearAllMocks();
    // Clear the in-memory store between tests
    groupModule._groups.clear();
  });

  test("Test 1: valid contribution returns txHash", async () => {
    const groupId = seedGroup([member1.publicKey(), member2.publicKey()]);

    const result = await recordContribution(
      groupId,
      member1.secret(),
      10_000_000,
    );

    expect(result).toHaveProperty("txHash", "mock-tx-hash-abc123");
    expect(result).toHaveProperty("groupStatus");
    expect(result.groupStatus.contributedThisCycle).toContain(
      member1.publicKey(),
    );
    expect(result.groupStatus.allContributed).toBe(false);
  });

  test("Test 2: throws if member is not in the group", async () => {
    const outsider = Keypair.random();
    const groupId = seedGroup([member1.publicKey(), member2.publicKey()]);

    await expect(
      recordContribution(groupId, outsider.secret(), 10_000_000),
    ).rejects.toThrow("not part of group");
  });

  test("Test 3: allContributed is true after all members contribute", async () => {
    const groupId = seedGroup([member1.publicKey(), member2.publicKey()]);

    // First member contributes
    const result1 = await recordContribution(
      groupId,
      member1.secret(),
      10_000_000,
    );
    expect(result1.groupStatus.allContributed).toBe(false);

    // Second member contributes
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
    groupModule._groups.clear();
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
