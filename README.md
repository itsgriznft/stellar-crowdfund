# Stellar Crowdfund

[![CI](https://github.com/itsgriznft/stellar-crowdfund/actions/workflows/ci.yml/badge.svg)](https://github.com/itsgriznft/stellar-crowdfund/actions/workflows/ci.yml)

A crowdfunding campaign that lives entirely in a Soroban smart contract on Stellar testnet.
Contributions are escrowed by the contract; if the goal is met by the deadline the recipient
withdraws the pot, and if it isn't, every contributor can pull their own money back.

Built for **Level 2 — Yellow Belt** of the [Stellar Journey to Mastery](https://www.risein.com/programs/stellar-journey-to-mastery-monthly-builder-challenges) builder challenge.

**Live demo:** https://itsgriznft.github.io/stellar-crowdfund/

---

## On-chain artifacts

| | |
|---|---|
| **Deployed contract** | [`CDPHKKFTKJLMOSJP3DW32YBTHUJA77AIGQ6YOUZMYBUS2QF2G5JQD3M2`](https://stellar.expert/explorer/testnet/contract/CDPHKKFTKJLMOSJP3DW32YBTHUJA77AIGQ6YOUZMYBUS2QF2G5JQD3M2) |
| **`contribute`, signed in this UI with Freighter** | [`a5736b0bf455180bccc8424835d76262c75b0025a57d66e12102b444f1c638ac`](https://stellar.expert/explorer/testnet/tx/a5736b0bf455180bccc8424835d76262c75b0025a57d66e12102b444f1c638ac) |
| **`contribute`, from the CLI** | [`41560ffe11e1aea38cf9ad9a6368aec233580b0ebe26bdc391cb9834e7e6fd23`](https://stellar.expert/explorer/testnet/tx/41560ffe11e1aea38cf9ad9a6368aec233580b0ebe26bdc391cb9834e7e6fd23) |
| **Deployment tx** | [`1add709150245e6516fa6ca6f30cb138c2b3a539608cf68642ae031093606255`](https://stellar.expert/explorer/testnet/tx/1add709150245e6516fa6ca6f30cb138c2b3a539608cf68642ae031093606255) |
| **Network** | Testnet |
| **Campaign token** | Native XLM, via its Stellar Asset Contract |

## Screenshots

**Wallet options** — Stellar Wallets Kit offers 12 wallets; installed ones are highlighted.

![Wallet options](screenshots/02-wallet-options.png)

**Live campaign** — progress bar and activity feed both driven by on-chain data.

![Campaign](screenshots/01-campaign-live.png)

**A real contribution** — signed with Freighter, confirmed on testnet, and picked up by the feed.

![Confirmed transaction](screenshots/03-tx-confirmed.png)

---

## What it does

**Multi-wallet.** [Stellar Wallets Kit](https://stellarwalletskit.dev/) v2 registers every module that
works without extra configuration — Freighter, xBull, Albedo, Lobstr, Rabet, Hana, Klever, OneKey,
Bitget, Fordefi, Cactus Link, D'CENT. The header shows which are actually installed in your browser.

**Reads and writes the contract.** `state()` and `contribution(address)` are read through simulation
(no signing, no fees). `contribute(address, amount)` is simulated, signed by your wallet, submitted,
and then polled to a final ledger result.

**Real-time events.** Every state change emits a typed contract event. The activity feed and the
progress bar are driven by polling `getEvents` from a cursor, so a contribution made by anyone —
from this UI or from the CLI — shows up within about five seconds without a page reload.

**Transaction status.** The UI walks through *simulating → signing → submitting → confirming →
success/failed*, and links the resulting hash to Stellar Expert.

**Error handling.** Failures are classified rather than dumped as raw strings:

| Kind | When |
|---|---|
| `WALLET_NOT_FOUND` | Chosen wallet isn't installed, or returned no address |
| `USER_REJECTED` | You declined the signature in the wallet |
| `INSUFFICIENT_BALANCE` | Amount exceeds spendable balance — caught before signing, and again from the token contract's `BalanceError` (`Error(Contract, #10)`) |
| `ACCOUNT_NOT_FUNDED` | Account doesn't exist on testnet yet |
| `CONTRACT_REJECTED` | The campaign contract said no (ended, goal met, nothing to refund…) |
| `NETWORK` | RPC unreachable, the transaction didn't confirm in time, or the network rejected it (`txTooLate`, `txBadSeq`, `txInsufficientFee`) |

Three failure classes reach the UI and each is decoded rather than dumped: the wallet's own errors, the
*contract's* error codes (`Error(Contract, #N)`), and the *network's* transaction result codes from
`sendTransaction`. The last one is easy to miss — a real Freighter run surfaced `txTooLate` as raw XDR
because the transaction had been built minutes before the wallet prompt was answered. Transactions are
now valid for five minutes, and the code is translated.

---

## Wallet & contract integration — code walkthrough

Reviewers have flagged that automated file sampling can skip the frontend integration files, so
here is exactly where that code lives and what it does. All of it is in this repository:

| File | Responsibility |
|---|---|
| [`web/src/lib/wallet.ts`](web/src/lib/wallet.ts) | Stellar Wallets Kit init, connect modal, signing |
| [`web/src/lib/stellar.ts`](web/src/lib/stellar.ts) | Contract reads (simulation), `contribute` write path, `getEvents` paging |
| [`web/src/lib/errors.ts`](web/src/lib/errors.ts) | Classifies wallet / contract / network failures |
| [`web/src/hooks/useWallet.ts`](web/src/hooks/useWallet.ts) | React state around connect/disconnect + balance |
| [`web/src/hooks/useCampaign.ts`](web/src/hooks/useCampaign.ts) | Polls state + events, drives the live feed |

**Connecting a wallet** — [`web/src/lib/wallet.ts`](web/src/lib/wallet.ts) registers every
Stellar Wallets Kit module and opens the kit's picker; the chosen wallet returns the address the
whole app runs on:

```ts
export function initWallets(): void {
  if (started) return;
  StellarWalletsKit.init({
    modules: defaultModules(),   // Freighter, xBull, Albedo, Lobstr, Rabet, Hana, …
    network: Networks.TESTNET,
    theme: SwkAppDarkTheme,
  });
  started = true;
}

export async function connect(): Promise<string> {
  initWallets();
  try {
    const { address } = await StellarWalletsKit.authModal();
    if (!address) throw new AppError('WALLET_NOT_FOUND', 'The wallet did not return an address.');
    return address;
  } catch (error) {
    throw classifyError(error);   // USER_REJECTED / WALLET_NOT_FOUND / …
  }
}

export async function signTransaction(xdr: string, address: string): Promise<string> {
  const { signedTxXdr } = await StellarWalletsKit.signTransaction(xdr, {
    address,
    networkPassphrase: NETWORK_PASSPHRASE,
  });
  return signedTxXdr;
}
```

**Calling the deployed contract from the frontend** — [`web/src/lib/stellar.ts`](web/src/lib/stellar.ts)
builds the `contribute` invocation with `@stellar/stellar-sdk`, has the wallet sign it, submits it,
and polls to a final ledger verdict, reporting every stage to the UI:

```ts
export async function contribute(contributor, amountStroops, sign, onStage) {
  onStage({ stage: 'simulating' });
  const source = await server.getAccount(contributor);
  const tx = new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: NETWORK_PASSPHRASE })
    .addOperation(
      crowdfund.call('contribute', addressArg(contributor), nativeToScVal(amountStroops, { type: 'i128' })),
    )
    .setTimeout(TX_VALID_SECONDS)          // 300s — the user still has to read the wallet prompt
    .build();
  const prepared = await server.prepareTransaction(tx);   // simulation + Soroban auth entries

  onStage({ stage: 'signing' });
  const signedXdr = await sign(prepared.toXDR());          // the wallet's signTransaction above

  onStage({ stage: 'submitting' });
  const sent = await server.sendTransaction(
    TransactionBuilder.fromXDR(signedXdr, NETWORK_PASSPHRASE) as Transaction,
  );
  if (sent.status === 'ERROR') throw transactionResultError(resultCode(sent.errorResult));

  onStage({ stage: 'confirming', hash: sent.hash });
  await waitForTransaction(sent.hash);                     // poll getTransaction to SUCCESS/FAILED
  onStage({ stage: 'success', hash: sent.hash });
  return sent.hash;
}
```

Reads (`state()`, `contribution(address)`) go through `server.simulateTransaction` only — no
signature, no fee — and the live feed pages `server.getEvents` from a cursor. A real `contribute`
signed with Freighter through exactly this path is
[`a5736b0b…38ac`](https://stellar.expert/explorer/testnet/tx/a5736b0bf455180bccc8424835d76262c75b0025a57d66e12102b444f1c638ac),
and the wallet picker itself is shown in the screenshot above.

---

## The contract

`contracts/crowdfund/src/lib.rs`

| Function | Auth | Description |
|---|---|---|
| `__constructor(token, recipient, goal, deadline)` | — | Rejects a non-positive goal or a deadline in the past |
| `contribute(contributor, amount)` | contributor | Transfers the token into escrow, emits `contributed` |
| `withdraw()` | recipient | Only after the deadline, only if the goal was met, only once |
| `refund(contributor)` | contributor | Only after the deadline, only if the goal was missed |
| `state()` | — | Goal, deadline, raised, contributor count, withdrawn |
| `contribution(address)` | — | What one address has put in |

Events: `contributed`, `withdrawn`, `refunded` — each carries the address as an indexed topic.

Twelve unit tests cover the money paths (escrow, withdraw, refund, no double-refund), the guards
(deadline, goal, auth, non-positive amounts), and the exact topic shape the frontend subscribes to.

```
cargo test
```

---

## Running it locally

**Prerequisites:** [Rust](https://rustup.rs/), the `wasm32v1-none` target, [Stellar CLI](https://developers.stellar.org/docs/tools/developer-tools/cli/install-cli), Node 22+.

```bash
rustup target add wasm32v1-none
```

### Contract

```bash
cargo test                # 12 unit tests
stellar contract build    # -> target/wasm32v1-none/release/crowdfund.wasm
```

### Deploy your own campaign

```bash
stellar keys generate deployer --network testnet --fund

stellar contract deploy \
  --wasm target/wasm32v1-none/release/crowdfund.wasm \
  --source deployer --network testnet \
  -- \
  --token "$(stellar contract id asset --asset native --network testnet)" \
  --recipient "$(stellar keys address deployer)" \
  --goal 10000000000 \
  --deadline $(( $(date +%s) + 2592000 ))
```

`goal` and `amount` are in **stroops** (1 XLM = 10,000,000 stroops); `deadline` is a Unix timestamp.

### Frontend

```bash
cd web
npm install
npm run dev      # http://localhost:5173
npm test         # 30 unit tests
```

Point it at your own deployment by setting `VITE_CONTRACT_ID`; otherwise it uses the one above.

```bash
VITE_CONTRACT_ID=C... npm run dev
```

### Try it end to end

Fund a second account and contribute from the CLI — the running page picks it up live:

```bash
stellar keys generate alice --network testnet --fund

stellar contract invoke \
  --id CDPHKKFTKJLMOSJP3DW32YBTHUJA77AIGQ6YOUZMYBUS2QF2G5JQD3M2 \
  --source alice --network testnet \
  -- contribute --contributor "$(stellar keys address alice)" --amount 250000000
```

---

## Layout

```
contracts/crowdfund/     Soroban contract + tests
web/src/lib/stellar.ts   contract reads, writes, event paging
web/src/lib/wallet.ts    Stellar Wallets Kit integration
web/src/lib/errors.ts    error classification
web/src/hooks/           campaign polling, wallet state
```

## Notes

- `ed25519-dalek` is pinned to 2.2.0 in `Cargo.lock`: `soroban-env-host` declares an open
  `>=2.0.0` requirement, and 3.0.0 changed the `rand_core` bounds it relies on.
- The activity feed backfills the last ~24h of events, not the RPC's full ~7-day retention
  window: a full backfill costs a dozen round trips. Campaign totals come from `state()`,
  which is always exact regardless of the feed window.
- Testnet data is periodically reset. If the contract address 404s, redeploy with the commands above.

## License

MIT
