import { useCallback, useEffect, useRef, useState } from 'react';

import { AppError, classifyError } from '../lib/errors';
import {
  readCampaignState,
  readContributionEvents,
  type CampaignState,
  type ContributionEvent,
} from '../lib/stellar';

const POLL_MS = 5_000;

export interface Campaign {
  state: CampaignState | null;
  events: ContributionEvent[];
  loading: boolean;
  error: AppError | null;
  /** Ledger time of the last successful read, so the UI can show liveness. */
  syncedAt: Date | null;
  refresh: () => void;
}

/**
 * Keeps campaign state and the contribution feed in sync with the ledger.
 *
 * State is re-read on every tick; events are pulled forward from a cursor so
 * each poll only transfers what is new. A failed poll leaves the last good data
 * on screen rather than blanking the page.
 */
export function useCampaign(): Campaign {
  const [state, setState] = useState<CampaignState | null>(null);
  const [events, setEvents] = useState<ContributionEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<AppError | null>(null);
  const [syncedAt, setSyncedAt] = useState<Date | null>(null);

  const cursor = useRef<string | undefined>(undefined);
  const seen = useRef(new Set<string>());
  const inFlight = useRef(false);

  const poll = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;

    try {
      // The first event fetch backfills the RPC's whole retention window, which
      // takes a dozen round trips. Don't make the progress bar wait on it.
      const statePromise = readCampaignState().then((next) => {
        setState(next);
        setLoading(false);
      });

      const feedPromise = readContributionEvents(cursor.current).then((feed) => {
        const fresh = feed.events.filter((event) => !seen.current.has(event.id));
        if (fresh.length > 0) {
          fresh.forEach((event) => seen.current.add(event.id));
          setEvents((current) => [...fresh, ...current].sort((a, b) => b.ledger - a.ledger));
        }
        if (feed.cursor) cursor.current = feed.cursor;
      });

      await Promise.all([statePromise, feedPromise]);

      setError(null);
      setSyncedAt(new Date());
    } catch (caught) {
      setError(classifyError(caught));
    } finally {
      inFlight.current = false;
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void poll();
    const timer = setInterval(() => void poll(), POLL_MS);
    return () => clearInterval(timer);
  }, [poll]);

  return { state, events, loading, error, syncedAt, refresh: () => void poll() };
}
