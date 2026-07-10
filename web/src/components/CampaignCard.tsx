import { contractUrl, CONTRACT_ID, formatXlm, shortAddress } from '../config';
import type { CampaignState } from '../lib/stellar';

function timeLeft(deadline: bigint): string {
  const seconds = Number(deadline) - Math.floor(Date.now() / 1000);
  if (seconds <= 0) return 'Campaign closed';

  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor((seconds % 86_400) / 3_600);
  const minutes = Math.floor((seconds % 3_600) / 60);

  if (days > 0) return `${days}d ${hours}h left`;
  if (hours > 0) return `${hours}h ${minutes}m left`;
  return `${minutes}m left`;
}

export function CampaignCard({ state, syncedAt }: { state: CampaignState; syncedAt: Date | null }) {
  const percent = state.goal > 0n ? Number((state.raised * 10_000n) / state.goal) / 100 : 0;
  const reached = state.raised >= state.goal;
  const closed = Number(state.deadline) * 1000 <= Date.now();

  return (
    <section className="card campaign">
      <header className="campaign__header">
        <div>
          <h2>Open Source Fund</h2>
          <p className="campaign__subtitle">
            Contributions are escrowed by the contract. If the goal is met by the deadline the recipient
            withdraws; otherwise every contributor can pull their money back.
          </p>
        </div>
        <span className={`pill ${closed ? 'pill--closed' : reached ? 'pill--reached' : 'pill--live'}`}>
          {closed ? 'Closed' : reached ? 'Goal reached' : 'Live'}
        </span>
      </header>

      <div className="progress" role="progressbar" aria-valuenow={Math.min(percent, 100)} aria-valuemin={0} aria-valuemax={100}>
        <div className="progress__fill" style={{ width: `${Math.min(percent, 100)}%` }} />
      </div>

      <div className="campaign__numbers">
        <div>
          <strong>{formatXlm(state.raised)}</strong>
          <span>raised of {formatXlm(state.goal)} XLM</span>
        </div>
        <div>
          <strong>{percent.toFixed(1)}%</strong>
          <span>funded</span>
        </div>
        <div>
          <strong>{state.contributors}</strong>
          <span>{state.contributors === 1 ? 'contributor' : 'contributors'}</span>
        </div>
        <div>
          <strong>{timeLeft(state.deadline)}</strong>
          <span>deadline {new Date(Number(state.deadline) * 1000).toLocaleDateString()}</span>
        </div>
      </div>

      <footer className="campaign__meta">
        <span>
          Contract{' '}
          <a href={contractUrl(CONTRACT_ID)} target="_blank" rel="noreferrer">
            {shortAddress(CONTRACT_ID)}
          </a>
        </span>
        <span>Recipient {shortAddress(state.recipient)}</span>
        <span className="campaign__sync">
          {syncedAt ? <>● synced {syncedAt.toLocaleTimeString()}</> : '○ syncing…'}
        </span>
      </footer>
    </section>
  );
}
