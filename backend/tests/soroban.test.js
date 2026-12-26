const { Keypair } = require("@stellar/stellar-sdk");

const mockPrepareTransaction = jest.fn(async () => ({
  toXDR: () => "MOCK_PREPARED_XDR",
}));
const mockSendTransaction = jest.fn(async () => ({
  status: "PENDING",
  hash: "soroban-tx-hash-123",
}));
const mockGetTransaction = jest.fn(async () => ({
  status: "SUCCESS",
  returnValue: null,
}));
const mockGetAccount = jest.fn(async (pub) => ({
  accountId: () => pub,
  sequenceNumber: () => "1",
  incrementSequenceNumber: jest.fn(),
}));

jest.mock("@stellar/stellar-sdk", () => {
  const actual = jest.requireActual("@stellar/stellar-sdk");
  return {
    ...actual,
    SorobanRpc: {
      ...actual.SorobanRpc,
      Server: jest.fn().mockImplementation(() => ({
        getAccount: mockGetAccount,
        prepareTransaction: mockPrepareTransaction,
        sendTransaction: mockSendTransaction,
        getTransaction: mockGetTransaction,
      })),
    },
    TransactionBuilder: Object.assign(
      jest.fn().mockImplementation(() => ({
        addOperation: jest.fn().mockReturnThis(),
        setTimeout: jest.fn().mockReturnThis(),
        build: jest.fn().mockReturnValue({}),
      })),
      {
        fromXDR: jest.fn(() => ({})),
      },
    ),
    Contract: jest.fn().mockImplementation(() => ({
      call: jest.fn(() => ({ type: "invokeHostFunction" })),
    })),
  };
});

const soroban = require("../src/soroban");

describe("Soroban RPC Client", () => {
  const admin = Keypair.random().publicKey();
  const member1 = Keypair.random().publicKey();
  const member2 = Keypair.random().publicKey();

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.CONTRACT_ID = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
    process.env.SOROBAN_RPC_URL = "https://soroban-testnet.stellar.org";
  });

  afterEach(() => {
    delete process.env.CONTRACT_ID;
    delete process.env.SOROBAN_RPC_URL;
  });

  test("isContractConfigured reflects env vars", () => {
    expect(soroban.isContractConfigured()).toBe(true);
    delete process.env.CONTRACT_ID;
    expect(soroban.isContractConfigured()).toBe(false);
  });

  test("buildCreateGroupTx, buildContributeTx, and buildTriggerPayoutTx return prepared XDR", async () => {
    const createRes = await soroban.buildCreateGroupTx({
      adminPublicKey: admin,
      tokenAddress: member1,
      members: [member1, member2],
      contributionAmount: 10_000_000,
      cycleDurationDays: 7,
    });
    expect(createRes.xdr).toBe("MOCK_PREPARED_XDR");

    const contribRes = await soroban.buildContributeTx({
      contractGroupId: 1,
      memberPublicKey: member1,
      amount: 10_000_000,
    });
    expect(contribRes.xdr).toBe("MOCK_PREPARED_XDR");

    const payoutRes = await soroban.buildTriggerPayoutTx({
      contractGroupId: 1,
      callerPublicKey: admin,
    });
    expect(payoutRes.xdr).toBe("MOCK_PREPARED_XDR");

    const pauseRes = await soroban.buildPauseGroupTx({
      contractGroupId: 1,
      adminPublicKey: admin,
    });
    expect(pauseRes.xdr).toBe("MOCK_PREPARED_XDR");

    const unpauseRes = await soroban.buildUnpauseGroupTx({
      contractGroupId: 1,
      adminPublicKey: admin,
    });
    expect(unpauseRes.xdr).toBe("MOCK_PREPARED_XDR");

    const refundRes = await soroban.buildRefundCycleTx({
      contractGroupId: 1,
      adminPublicKey: admin,
    });
    expect(refundRes.xdr).toBe("MOCK_PREPARED_XDR");

    const depositCollatRes = await soroban.buildDepositCollateralTx({
      contractGroupId: 1,
      memberPublicKey: member1,
    });
    expect(depositCollatRes.xdr).toBe("MOCK_PREPARED_XDR");

    const slashRes = await soroban.buildSlashDefaulterTx({
      contractGroupId: 1,
      callerPublicKey: admin,
      defaulterPublicKey: member2,
    });
    expect(slashRes.xdr).toBe("MOCK_PREPARED_XDR");

    const evictRes = await soroban.buildEvictDefaulterTx({
      contractGroupId: 1,
      callerPublicKey: admin,
      defaulterPublicKey: member2,
    });
    expect(evictRes.xdr).toBe("MOCK_PREPARED_XDR");

    const withdrawCollatRes = await soroban.buildWithdrawCollateralTx({
      contractGroupId: 1,
      memberPublicKey: member1,
    });
    expect(withdrawCollatRes.xdr).toBe("MOCK_PREPARED_XDR");
  });

  test("submitSignedTx polls until SUCCESS", async () => {
    const res = await soroban.submitSignedTx("SIGNED_XDR");
    expect(res.status).toBe("SUCCESS");
    expect(res.txHash).toBe("soroban-tx-hash-123");
    expect(mockSendTransaction).toHaveBeenCalledTimes(1);
    expect(mockGetTransaction).toHaveBeenCalledWith("soroban-tx-hash-123");
  });
});
