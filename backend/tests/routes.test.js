const { Keypair } = require("@stellar/stellar-sdk");

jest.mock("../src/stellar", () => {
  const { Keypair: KP } = require("@stellar/stellar-sdk");
  return {
    initStellarServer: jest.fn(() => ({
      loadAccount: jest.fn(async (publicKey) => ({
        id: publicKey,
        sequence: "1000",
        incrementSequenceNumber: jest.fn(),
        sequenceNumber: jest.fn(() => "1000"),
        accountId: jest.fn(() => publicKey),
      })),
      fetchBaseFee: jest.fn(async () => 100),
      submitTransaction: jest.fn(async () => ({ hash: "route-mock-tx-hash" })),
    })),
    createMultisigAccount: jest.fn(async () => ({
      groupAccountPublicKey: KP.random().publicKey(),
      groupAccountSecretKey: KP.random().secret(),
    })),
    getNetworkPassphrase: jest.fn(() => "Test SDF Network ; September 2015"),
    buildPaymentXdr: jest.fn(),
    submitHorizonSignedXdr: jest.fn(),
  };
});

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

const app = require("../src/index");
const store = require("../src/store");

describe("HTTP API Routes", () => {
  let server;
  let baseUrl;

  const admin = Keypair.random();
  const m1 = Keypair.random();
  const m2 = Keypair.random();
  const outsider = Keypair.random();

  beforeAll((done) => {
    server = app.listen(0, () => {
      const { port } = server.address();
      baseUrl = `http://127.0.0.1:${port}`;
      done();
    });
  });

  afterAll((done) => {
    server.close(done);
  });

  beforeEach(() => {
    store.clear();
  });

  test("GET /health returns ok", async () => {
    const res = await fetch(`${baseUrl}/health`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("ok");
  });

  test("full HTTP lifecycle: create -> list -> status -> members -> contribute -> payout", async () => {
    // 1. Create group
    const createRes = await fetch(`${baseUrl}/api/groups/create`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        adminSecret: admin.secret(),
        members: [m1.publicKey(), m2.publicKey()],
        contributionAmount: 10_000_000,
        cycleDurationDays: 7,
      }),
    });
    expect(createRes.status).toBe(201);
    const created = await createRes.json();
    expect(created.id).toBeDefined();

    // 2. List groups
    const listRes = await fetch(`${baseUrl}/api/groups`);
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json();
    expect(listBody.groups).toHaveLength(1);

    // 3. Status & members
    const statusRes = await fetch(`${baseUrl}/api/groups/${created.id}/status`);
    expect(statusRes.status).toBe(200);
    const statusBody = await statusRes.json();
    expect(statusBody.currentCycle).toBe(1);
    expect(statusBody.allContributed).toBe(false);

    const membersRes = await fetch(`${baseUrl}/api/groups/${created.id}/members`);
    expect(membersRes.status).toBe(200);
    const membersBody = await membersRes.json();
    expect(membersBody.totalMembers).toBe(2);

    // 4. Contribute error cases: 404, 403, 400 wrong amount
    const notFoundRes = await fetch(`${baseUrl}/api/groups/does-not-exist/contribute`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ memberSecret: m1.secret(), amount: 10_000_000 }),
    });
    expect(notFoundRes.status).toBe(404);

    const outsiderRes = await fetch(`${baseUrl}/api/groups/${created.id}/contribute`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ memberSecret: outsider.secret(), amount: 10_000_000 }),
    });
    expect(outsiderRes.status).toBe(403);

    const wrongAmountRes = await fetch(`${baseUrl}/api/groups/${created.id}/contribute`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ memberSecret: m1.secret(), amount: 1_000_000 }),
    });
    expect(wrongAmountRes.status).toBe(400);

    // 5. Valid contributions + duplicate 409 check
    const c1 = await fetch(`${baseUrl}/api/groups/${created.id}/contribute`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ memberSecret: m1.secret(), amount: 10_000_000 }),
    });
    expect(c1.status).toBe(200);

    const dupRes = await fetch(`${baseUrl}/api/groups/${created.id}/contribute`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ memberSecret: m1.secret(), amount: 10_000_000 }),
    });
    expect(dupRes.status).toBe(409);

    // Payout before all contributed -> 400
    const earlyPayout = await fetch(`${baseUrl}/api/groups/${created.id}/payout`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(earlyPayout.status).toBe(400);

    // Second member contributes
    const c2 = await fetch(`${baseUrl}/api/groups/${created.id}/contribute`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ memberSecret: m2.secret(), amount: 10_000_000 }),
    });
    expect(c2.status).toBe(200);
    const c2Body = await c2.json();
    expect(c2Body.groupStatus.allContributed).toBe(true);

    // Cycle 1 payout
    const p1 = await fetch(`${baseUrl}/api/groups/${created.id}/payout`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(p1.status).toBe(200);
    const p1Body = await p1.json();
    expect(p1Body.success).toBe(true);
    expect(p1Body.groupStatus.currentCycle).toBe(2);

    // Cycle 2 contributions + payout -> completed
    await fetch(`${baseUrl}/api/groups/${created.id}/contribute`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ memberSecret: m1.secret(), amount: 10_000_000 }),
    });
    await fetch(`${baseUrl}/api/groups/${created.id}/contribute`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ memberSecret: m2.secret(), amount: 10_000_000 }),
    });

    const p2 = await fetch(`${baseUrl}/api/groups/${created.id}/payout`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(p2.status).toBe(200);
    const p2Body = await p2.json();
    expect(p2Body.groupStatus.status).toBe("completed");
  });

  test("pause, unpause, and refund HTTP endpoints enforce auth and lifecycle rules", async () => {
    const createRes = await fetch(`${baseUrl}/api/groups/create`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        adminPublicKey: admin.publicKey(),
        members: [m1.publicKey(), m2.publicKey()],
        contributionAmount: 10_000_000,
        cycleDurationDays: 7,
      }),
    });
    expect(createRes.status).toBe(201);
    const created = await createRes.json();

    // Non-admin pause -> 403
    const nonAdminPause = await fetch(`${baseUrl}/api/groups/${created.id}/pause`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ adminPublicKey: m1.publicKey() }),
    });
    expect(nonAdminPause.status).toBe(403);

    // Admin pause -> 200
    const pauseRes = await fetch(`${baseUrl}/api/groups/${created.id}/pause`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ adminPublicKey: admin.publicKey() }),
    });
    expect(pauseRes.status).toBe(200);
    expect((await pauseRes.json()).groupStatus.status).toBe("paused");

    // Double pause -> 409
    const doublePause = await fetch(`${baseUrl}/api/groups/${created.id}/pause`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ adminPublicKey: admin.publicKey() }),
    });
    expect(doublePause.status).toBe(409);

    // Contribute while paused -> 400
    const pausedContrib = await fetch(`${baseUrl}/api/groups/${created.id}/contribute`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ memberSecret: m1.secret(), amount: 10_000_000 }),
    });
    expect(pausedContrib.status).toBe(400);

    // Admin unpause -> 200
    const unpauseRes = await fetch(`${baseUrl}/api/groups/${created.id}/unpause`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ adminPublicKey: admin.publicKey() }),
    });
    expect(unpauseRes.status).toBe(200);
    expect((await unpauseRes.json()).groupStatus.status).toBe("active");

    // Unpause while active -> 400
    const badUnpause = await fetch(`${baseUrl}/api/groups/${created.id}/unpause`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ adminPublicKey: admin.publicKey() }),
    });
    expect(badUnpause.status).toBe(400);

    // Record a contribution, then test refund before and after deadline
    const contribRes = await fetch(`${baseUrl}/api/groups/${created.id}/contribute`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ memberSecret: m1.secret(), amount: 10_000_000 }),
    });
    expect(contribRes.status).toBe(200);

    const earlyRefund = await fetch(`${baseUrl}/api/groups/${created.id}/refund`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ adminPublicKey: admin.publicKey() }),
    });
    expect(earlyRefund.status).toBe(400);

    // Backdate cycleStartedAt past 7 days so cycle is overdue
    const stored = store.getGroup(created.id);
    stored.cycleStartedAt = Date.now() - 8 * 86_400_000;
    store.saveGroup(stored);

    const refundRes = await fetch(`${baseUrl}/api/groups/${created.id}/refund`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ adminPublicKey: admin.publicKey() }),
    });
    expect(refundRes.status).toBe(200);
    const refundBody = await refundRes.json();
    expect(refundBody.success).toBe(true);
    expect(refundBody.refundedMembers).toEqual([m1.publicKey()]);

    const statusAfter = await fetch(`${baseUrl}/api/groups/${created.id}/status`);
    const statusJson = await statusAfter.json();
    expect(statusJson.contributedThisCycle).toEqual([]);
    expect(statusJson.transactions.some((t) => t.type === "refund")).toBe(true);
  });

  test("GET /:id/keeper-tasks reports overdue defaulter slash tasks", async () => {
    const createRes = await fetch(`${baseUrl}/api/groups/create`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        adminPublicKey: admin.publicKey(),
        members: [m1.publicKey(), m2.publicKey()],
        contributionAmount: 10_000_000,
        cycleDurationDays: 7,
      }),
    });
    const created = await createRes.json();

    const stored = store.getGroup(created.id);
    stored.keeperFeeBps = 100;
    stored.cycleStartedAt = Date.now() - 8 * 86_400_000;
    store.saveGroup(stored);

    const tasksRes = await fetch(`${baseUrl}/api/groups/${created.id}/keeper-tasks`);
    expect(tasksRes.status).toBe(200);
    const tasksBody = await tasksRes.json();
    expect(tasksBody.isOverdue).toBe(true);
    expect(tasksBody.tasks).toHaveLength(2);
    expect(tasksBody.tasks[0].action).toBe("slash_defaulter");
    expect(tasksBody.tasks[0].estimatedReward).toBe(100_000);
  });
});
