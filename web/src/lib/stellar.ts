import {
  Account,
  Address,
  BASE_FEE,
  Contract,
  nativeToScVal,
  rpc,
  scValToNative,
  TransactionBuilder,
  type Transaction,
  type xdr,
} from '@stellar/stellar-sdk';

import {
  CONTRACT_ID,
  NATIVE_SAC,
  NETWORK_PASSPHRASE,
  RPC_URL,
  SIMULATION_SOURCE,
} from '../config';
import { AppError, classifyError, transactionResultError } from './errors';

export const server = new rpc.Server(RPC_URL);
const crowdfund = new Contract(CONTRACT_ID);
const nativeToken = new Contract(NATIVE_SAC);

/**
 * How long a built transaction stays valid. The clock starts at build time and
 * the user still has to read and approve a wallet prompt, so this is generous.
 */
const TX_VALID_SECONDS = 300;

export interface CampaignState {
  token: string;
  recipient: string;
  goal: bigint;
  deadline: bigint;
  raised: bigint;
  contributors: number;
  withdrawn: boolean;
}

export interface ContributionEvent {
  id: string;
  txHash: string;
  ledger: number;
  at: Date;
  contributor: string;
  amount: bigint;
  raised: bigint;
}

export type TxStage = 'idle' | 'simulating' | 'signing' | 'submitting' | 'confirming' | 'success' | 'failed';

export interface TxProgress {
  stage: TxStage;
  hash?: string;
  error?: AppError;
  /** Which stage a failure happened in, so earlier ones stay marked done. */
  failedAt?: TxStage;
}

/** Sign an XDR and hand back the signed XDR. Supplied by the wallet layer. */
export type Signer = (xdr: string) => Promise<string>;

// ---------------------------------------------------------------- reads

/**
 * Run a contract call through simulation only. Nothing is signed or submitted,
 * so this works for any address, connected or not.
 */
async function simulateRead(contract: Contract, method: string, ...args: xdr.ScVal[]): Promise<unknown> {
  const source = new Account(SIMULATION_SOURCE, '0');
  const tx = new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: NETWORK_PASSPHRASE })
    .addOperation(contract.call(method, ...args))
    .setTimeout(30)
    .build();

  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw classifyError(new Error(sim.error));
  if (!sim.result) throw new AppError('UNKNOWN', `\`${method}\` returned nothing.`);

  return scValToNative(sim.result.retval);
}

export async function readCampaignState(): Promise<CampaignState> {
  const raw = (await simulateRead(crowdfund, 'state')) as Record<string, unknown>;
  return {
    token: String(raw.token),
    recipient: String(raw.recipient),
    goal: BigInt(raw.goal as bigint),
    deadline: BigInt(raw.deadline as bigint),
    raised: BigInt(raw.raised as bigint),
    contributors: Number(raw.contributors),
    withdrawn: Boolean(raw.withdrawn),
  };
}

export async function readContribution(address: string): Promise<bigint> {
  const value = await simulateRead(crowdfund, 'contribution', addressArg(address));
  return BigInt(value as bigint);
}

/** Native XLM balance of an account, in stroops, read through the token contract. */
export async function readBalance(address: string): Promise<bigint> {
  const value = await simulateRead(nativeToken, 'balance', addressArg(address));
  return BigInt(value as bigint);
}

// ---------------------------------------------------------------- events

const EVENT_FILTER = [{ type: 'contract' as const, contractIds: [CONTRACT_ID] }];

/** Roughly 24 hours at ~5s per ledger — what the activity feed backfills. */
const FEED_WINDOW_LEDGERS = 17_280;

/**
 * A single `getEvents` call scans about 10k ledgers before stopping and handing
 * back a cursor, so the feed window takes two pages. The cap is slack for a
 * client that fell behind, not a normal cost.
 */
const MAX_PAGES = 8;

/**
 * Contribution events, newest first.
 *
 * Pass the `cursor` from the previous call to fetch only what happened since;
 * omit it to backfill the recent window. Either way this pages forward until it
 * catches up with the current ledger.
 *
 * The feed deliberately does not backfill the RPC's full retention window: that
 * is ~120k ledgers, a dozen round trips, and seconds of latency before anything
 * renders. Campaign totals come from `state()`, which is always exact.
 */
export async function readContributionEvents(cursor?: string): Promise<{
  events: ContributionEvent[];
  cursor: string;
}> {
  let next = cursor;
  let startLedger = next ? undefined : await feedStartLedger();
  const collected: ContributionEvent[] = [];

  for (let page = 0; page < MAX_PAGES; page += 1) {
    const response = next
      ? await server.getEvents({ cursor: next, filters: EVENT_FILTER, limit: 200 })
      : await server.getEvents({ startLedger: startLedger!, filters: EVENT_FILTER, limit: 200 });

    collected.push(...response.events.filter(isContribution).map(toContributionEvent));

    if (!response.cursor) break;
    next = response.cursor;
    startLedger = undefined;

    // Caught up with the head of the chain; nothing more to page through.
    if (ledgerOfCursor(response.cursor) >= response.latestLedger) break;
  }

  return { events: collected, cursor: next ?? '' };
}

const isContribution = (event: rpc.Api.EventResponse) => topicSymbol(event.topic[0]) === 'contributed';

function toContributionEvent(event: rpc.Api.EventResponse): ContributionEvent {
  const data = scValToNative(event.value) as { amount: bigint; raised: bigint };
  return {
    id: event.id,
    txHash: event.txHash,
    ledger: event.ledger,
    at: new Date(event.ledgerClosedAt),
    contributor: String(scValToNative(event.topic[1])),
    amount: BigInt(data.amount),
    raised: BigInt(data.raised),
  };
}

/** A cursor is `<toid>-<index>`, and the ledger sits in the toid's high 32 bits. */
function ledgerOfCursor(cursor: string): number {
  try {
    return Number(BigInt(cursor.split('-')[0]) >> 32n);
  } catch {
    return 0;
  }
}

/**
 * Where the feed starts reading.
 *
 * The RPC rejects a `startLedger` older than its retention window, and only
 * reveals that window's bounds inside a `getEvents` response — so ask about the
 * current ledger first and read `oldestLedger` off the reply, then walk back at
 * most one feed window from the head.
 */
async function feedStartLedger(): Promise<number> {
  const latest = await server.getLatestLedger();
  const probe = await server.getEvents({ startLedger: latest.sequence, filters: EVENT_FILTER, limit: 1 });
  return Math.max(probe.oldestLedger, latest.sequence - FEED_WINDOW_LEDGERS, 1);
}

function topicSymbol(topic: xdr.ScVal | undefined): string | undefined {
  if (!topic) return undefined;
  try {
    return String(scValToNative(topic));
  } catch {
    return undefined;
  }
}

// ---------------------------------------------------------------- writes

/**
 * Simulate, sign, submit and then watch a `contribute` call all the way to a
 * final ledger result, reporting each stage as it happens.
 */
export async function contribute(
  contributor: string,
  amountStroops: bigint,
  sign: Signer,
  onStage: (progress: TxProgress) => void,
): Promise<string> {
  onStage({ stage: 'simulating' });

  const source = await server.getAccount(contributor);
  const tx = new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: NETWORK_PASSPHRASE })
    .addOperation(
      crowdfund.call('contribute', addressArg(contributor), nativeToScVal(amountStroops, { type: 'i128' })),
    )
    // The clock starts when the transaction is built, and the user still has to
    // read and approve a wallet prompt. Two minutes is not enough for that.
    .setTimeout(TX_VALID_SECONDS)
    .build();

  // Simulates, then attaches the Soroban auth entries and resource footprint.
  const prepared = await server.prepareTransaction(tx);

  onStage({ stage: 'signing' });
  const signedXdr = await sign(prepared.toXDR());
  const signed = TransactionBuilder.fromXDR(signedXdr, NETWORK_PASSPHRASE) as Transaction;

  onStage({ stage: 'submitting' });
  const sent = await server.sendTransaction(signed);
  if (sent.status === 'ERROR') {
    throw transactionResultError(resultCode(sent.errorResult));
  }

  onStage({ stage: 'confirming', hash: sent.hash });
  await waitForTransaction(sent.hash);

  onStage({ stage: 'success', hash: sent.hash });
  return sent.hash;
}

/** Poll until the ledger has a verdict on this transaction. */
async function waitForTransaction(hash: string, timeoutMs = 60_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const result = await server.getTransaction(hash);

    if (result.status === rpc.Api.GetTransactionStatus.SUCCESS) return;
    if (result.status === rpc.Api.GetTransactionStatus.FAILED) {
      // Contract errors surface during simulation, so a transaction that fails
      // this late failed for a ledger-level reason.
      throw transactionResultError(resultCode(result.resultXdr));
    }
    await sleep(1_000);
  }

  throw new AppError(
    'NETWORK',
    'The transaction did not confirm in time.',
    `It may still land. Check ${hash} on the explorer.`,
  );
}

/**
 * Pull the transaction result code (`txTooLate`, `txBadSeq`, …) out of an XDR
 * result. Falls back to a name rather than letting the raw XDR reach the UI.
 */
function resultCode(result: xdr.TransactionResult | undefined): string {
  try {
    return result?.result().switch().name ?? 'txUnknown';
  } catch {
    return 'txUnknown';
  }
}

const addressArg = (address: string) => new Address(address).toScVal();
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
