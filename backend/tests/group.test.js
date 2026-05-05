const { createGroup } = require('../src/group');
const { createMultisigAccount } = require('../src/stellar');
const { Keypair } = require('@stellar/stellar-sdk');

// Mock stellar.js functions
jest.mock('../src/stellar', () => ({
  createMultisigAccount: jest.fn(),
  initStellarServer: jest.fn()
}));

describe('Group Creation Logic', () => {
  const adminKeypair = Keypair.random();
  const adminSecret = adminKeypair.secret();
  const adminPublicKey = adminKeypair.publicKey();
  const members = [
    'GD6W6XGPDWFTI6X34NVX3Y7GXVZPVVTSX7YF6XGPDWFTI6X34NVX3Y7G',
    'GCIK3I4S2S2S2S2S2S2S2S2S2S2S2S2S2S2S2S2S2S2S2S2S2S2S2S2'
  ];

  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('Happy Path: creates a group with valid inputs', async () => {
    createMultisigAccount.mockResolvedValue({
      groupAccountPublicKey: 'GBCN6W6XGPDWFTI6X34NVX3Y7GXVZPVVTSX7YF6XGPDWFTI6X34NVX3Y7G',
      groupAccountSecretKey: 'SBCN6W6XGPDWFTI6X34NVX3Y7GXVZPVVTSX7YF6XGPDWFTI6X34NVX3Y7G'
    });

    const contributionAmount = 10000000; // 1 XLM in stroops
    const cycleDays = 7;

    const group = await createGroup(adminSecret, members, contributionAmount, cycleDays);

    expect(group).toHaveProperty('id');
    expect(group.admin).toBe(adminPublicKey);
    expect(group.members).toEqual(members);
    expect(group.contributionAmount).toBe(contributionAmount);
    expect(group.cycleDurationDays).toBe(cycleDays);
    expect(group.status).toBe('active');
    expect(group).toHaveProperty('groupAccountPublicKey');
    expect(group.recipientQueue).toHaveLength(2);
    expect(createMultisigAccount).toHaveBeenCalledWith(
      expect.any(Object), // Keypair
      members,
      expect.any(Number) // threshold
    );
  });

  test('Error Case: throws if members array has fewer than 2 members', async () => {
    const singleMember = [members[0]];
    await expect(createGroup(adminSecret, singleMember, 100, 7))
      .rejects.toThrow("A group must have at least 2 members.");
  });

  test('Error Case: throws if contributionAmount is zero or negative', async () => {
    await expect(createGroup(adminSecret, members, 0, 7))
      .rejects.toThrow("Contribution amount must be greater than zero.");
    
    await expect(createGroup(adminSecret, members, -10, 7))
      .rejects.toThrow("Contribution amount must be greater than zero.");
  });
});

// Note: Integration tests against testnet coming in later phase.
