import { useState } from 'react';

import './App.css';
import { ActivityFeed } from './components/ActivityFeed';
import { CampaignCard } from './components/CampaignCard';
import { ContributeForm } from './components/ContributeForm';
import { ErrorBanner } from './components/ErrorBanner';
import { TxStatus } from './components/TxStatus';
import { WalletBar } from './components/WalletBar';
import { useCampaign } from './hooks/useCampaign';
import { useWallet } from './hooks/useWallet';
import type { TxProgress } from './lib/stellar';

export default function App() {
  const wallet = useWallet();
  const campaign = useCampaign();
  const [progress, setProgress] = useState<TxProgress>({ stage: 'idle' });

  // A failed contribution reports through the tx panel below; anything the
  // wallet or the poller hits is a page-level problem worth a banner. A poll
  // failure is only shown once there is no state left to display.
  const banner = progress.error ?? wallet.error ?? (campaign.state ? null : campaign.error);

  return (
    <div className="page">
      <header className="page__header">
        <div>
          <h1>Stellar Crowdfund</h1>
          <p className="muted">Soroban escrow on testnet · Yellow Belt</p>
        </div>
        <WalletBar wallet={wallet} />
      </header>

      {banner && (
        <ErrorBanner
          error={banner}
          onDismiss={progress.error ? () => setProgress({ stage: 'idle' }) : undefined}
        />
      )}

      {campaign.state ? (
        <main className="page__body">
          <CampaignCard state={campaign.state} syncedAt={campaign.syncedAt} />

          <div className="page__columns">
            <div className="page__column">
              <ContributeForm
                wallet={wallet}
                state={campaign.state}
                progress={progress}
                onProgress={setProgress}
                onConfirmed={campaign.refresh}
              />
              <TxStatus progress={progress} />
            </div>
            <ActivityFeed events={campaign.events} you={wallet.address} />
          </div>
        </main>
      ) : (
        campaign.loading && (
          <section className="card">
            <p className="muted">Reading campaign state from the ledger…</p>
          </section>
        )
      )}

      <footer className="page__footer muted">
        Testnet only. Get free XLM from{' '}
        <a href="https://lab.stellar.org/account/fund" target="_blank" rel="noreferrer">
          friendbot
        </a>
        .
      </footer>
    </div>
  );
}
