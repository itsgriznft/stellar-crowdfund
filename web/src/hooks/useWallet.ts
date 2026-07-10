import { useCallback, useEffect, useState } from 'react';

import { AppError, classifyError } from '../lib/errors';
import * as wallet from '../lib/wallet';
import { readBalance, readContribution } from '../lib/stellar';

export interface Wallet {
  address: string | null;
  balance: bigint | null;
  contributed: bigint | null;
  connecting: boolean;
  error: AppError | null;
  connect: () => Promise<void>;
  disconnect: () => Promise<void>;
  refresh: () => Promise<void>;
}

export function useWallet(): Wallet {
  const [address, setAddress] = useState<string | null>(null);
  const [balance, setBalance] = useState<bigint | null>(null);
  const [contributed, setContributed] = useState<bigint | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<AppError | null>(null);

  useEffect(() => {
    wallet.initWallets();
  }, []);

  const refresh = useCallback(async () => {
    if (!address) return;
    try {
      const [nextBalance, nextContribution] = await Promise.all([
        readBalance(address),
        readContribution(address),
      ]);
      setBalance(nextBalance);
      setContributed(nextContribution);
    } catch (caught) {
      // An account that exists in the wallet but not on testnet has no balance
      // to read; surface it rather than showing a stale number.
      setBalance(null);
      setError(classifyError(caught));
    }
  }, [address]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const connect = useCallback(async () => {
    setConnecting(true);
    setError(null);
    try {
      setAddress(await wallet.connect());
    } catch (caught) {
      setError(classifyError(caught));
    } finally {
      setConnecting(false);
    }
  }, []);

  const disconnect = useCallback(async () => {
    await wallet.disconnect();
    setAddress(null);
    setBalance(null);
    setContributed(null);
    setError(null);
  }, []);

  return { address, balance, contributed, connecting, error, connect, disconnect, refresh };
}
