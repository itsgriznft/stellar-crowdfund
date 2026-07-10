export const NETWORK_PASSPHRASE = 'Test SDF Network ; September 2015';
export const RPC_URL = 'https://soroban-testnet.stellar.org';

/** Deployed by `stellar contract deploy` — see README. */
export const CONTRACT_ID =
  import.meta.env.VITE_CONTRACT_ID ?? 'CDPHKKFTKJLMOSJP3DW32YBTHUJA77AIGQ6YOUZMYBUS2QF2G5JQD3M2';

/** Stellar Asset Contract for native XLM on testnet. */
export const NATIVE_SAC = 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC';

/**
 * Read-only calls are simulated, never submitted, but the RPC still wants a
 * source account that exists. Any funded testnet account works; this is the
 * campaign deployer. No secret key is involved.
 */
export const SIMULATION_SOURCE = 'GDGMCDU5HPC2Z7B6XO67IO5AZZR6NRITVS3E47WJ7LAQJBNAX2I2NJTC';

export const STROOPS_PER_XLM = 10_000_000n;

/**
 * Every Stellar account must keep a minimum balance on-chain (2 base reserves
 * = 1 XLM, plus 0.5 per subentry). Reserving a little more than that keeps the
 * contribution from failing at signing time over a few stroops of fees.
 */
export const RESERVE_BUFFER_STROOPS = 15_000_000n; // 1.5 XLM

export const txUrl = (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`;
export const accountUrl = (id: string) => `https://stellar.expert/explorer/testnet/account/${id}`;
export const contractUrl = (id: string) => `https://stellar.expert/explorer/testnet/contract/${id}`;

export function formatXlm(stroops: bigint, maxDecimals = 4): string {
  const negative = stroops < 0n;
  const abs = negative ? -stroops : stroops;
  const whole = abs / STROOPS_PER_XLM;
  const frac = abs % STROOPS_PER_XLM;

  let fracText = frac.toString().padStart(7, '0').slice(0, maxDecimals).replace(/0+$/, '');
  fracText = fracText ? `.${fracText}` : '';
  return `${negative ? '-' : ''}${whole.toLocaleString('en-US')}${fracText}`;
}

/** Parse a user-typed XLM amount into stroops. Throws on anything malformed. */
export function parseXlm(input: string): bigint {
  const trimmed = input.trim();
  if (!/^\d*\.?\d*$/.test(trimmed) || trimmed === '' || trimmed === '.') {
    throw new Error('Enter a number, for example 25.5');
  }
  const [whole, frac = ''] = trimmed.split('.');
  if (frac.length > 7) throw new Error('XLM has at most 7 decimal places');
  return BigInt(whole || '0') * STROOPS_PER_XLM + BigInt((frac + '0000000').slice(0, 7));
}

export const shortAddress = (address: string) => `${address.slice(0, 4)}…${address.slice(-4)}`;
