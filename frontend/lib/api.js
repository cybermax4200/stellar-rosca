import axios from 'axios';

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';

const client = axios.create({
  baseURL: API_BASE_URL,
  headers: { 'Content-Type': 'application/json' },
  timeout: 15000,
});

function extractError(err) {
  const data = err?.response?.data;
  if (data?.details) return `${data.error || 'Error'}: ${data.details}`;
  if (data?.error) return data.error;
  return err?.message || 'Request failed';
}

export async function getHealth() {
  try {
    const { data } = await client.get('/health');
    return data;
  } catch (err) {
    throw new Error(extractError(err));
  }
}

export async function listGroups(member) {
  try {
    const params = member ? { member } : {};
    const { data } = await client.get('/api/groups', { params });
    return data.groups || [];
  } catch (err) {
    throw new Error(extractError(err));
  }
}

export async function createGroup(payload) {
  try {
    const { data } = await client.post('/api/groups/create', payload);
    return data;
  } catch (err) {
    throw new Error(extractError(err));
  }
}

export async function getGroupStatus(id) {
  try {
    const { data } = await client.get(`/api/groups/${id}/status`);
    return data;
  } catch (err) {
    throw new Error(extractError(err));
  }
}

export async function getGroupMembers(id) {
  try {
    const { data } = await client.get(`/api/groups/${id}/members`);
    return data;
  } catch (err) {
    throw new Error(extractError(err));
  }
}

export async function addMember(id, memberAddress) {
  try {
    const { data } = await client.post(`/api/groups/${id}/members`, {
      memberAddress,
    });
    return data;
  } catch (err) {
    throw new Error(extractError(err));
  }
}

export async function contribute(id, payload) {
  try {
    const { data } = await client.post(`/api/groups/${id}/contribute`, payload);
    return data;
  } catch (err) {
    throw new Error(extractError(err));
  }
}

export async function triggerPayout(id, payload = {}) {
  try {
    const { data } = await client.post(`/api/groups/${id}/payout`, payload);
    return data;
  } catch (err) {
    throw new Error(extractError(err));
  }
}

export async function prepareTx(payload) {
  try {
    const { data } = await client.post('/api/groups/prepare', payload);
    return data;
  } catch (err) {
    throw new Error(extractError(err));
  }
}

export async function submitSignedTx(payload) {
  try {
    const { data } = await client.post('/api/groups/submit', payload);
    return data;
  } catch (err) {
    throw new Error(extractError(err));
  }
}

export async function pauseGroup(id, payload = {}) {
  try {
    const { data } = await client.post(`/api/groups/${id}/pause`, payload);
    return data;
  } catch (err) {
    throw new Error(extractError(err));
  }
}

export async function unpauseGroup(id, payload = {}) {
  try {
    const { data } = await client.post(`/api/groups/${id}/unpause`, payload);
    return data;
  } catch (err) {
    throw new Error(extractError(err));
  }
}

export async function refundCycle(id, payload = {}) {
  try {
    const { data } = await client.post(`/api/groups/${id}/refund`, payload);
    return data;
  } catch (err) {
    throw new Error(extractError(err));
  }
}

export function getExplorerTxUrl(txHash) {
  if (typeof txHash === 'string' && /^[0-9a-f]{64}$/i.test(txHash)) {
    return `https://stellar.expert/explorer/testnet/tx/${txHash}`;
  }
  return null;
}

export function formatStroopsToXlm(stroops) {
  if (typeof stroops !== 'number' || Number.isNaN(stroops)) return '0';
  const xlm = stroops / 10_000_000;
  return Number.isInteger(xlm) ? String(xlm) : xlm.toFixed(2);
}

export function shortenAddress(addr) {
  if (!addr || addr.length < 12) return addr || '';
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}
