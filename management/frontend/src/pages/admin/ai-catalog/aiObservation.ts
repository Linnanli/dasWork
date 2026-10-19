import { EnterpriseError } from '@/api/enterprise/request';

/** Observe public DTOs only. Polling never reports user activity or submits a command. */
export function observeAi<T>(options: {
  read: () => Promise<T>;
  current: () => boolean;
  onValue: (value: T) => void;
  onFailure: (failure: unknown, accessLost: boolean) => void;
  nextDelay: (value: T) => number;
}) {
  let stopped = false;
  let denied = false;
  let pending = false;
  let failures = 0;
  let timer: number | undefined;
  const cancelTimer = () => {
    if (timer !== undefined) window.clearTimeout(timer);
    timer = undefined;
  };
  const schedule = (delay: number) => {
    cancelTimer();
    if (!stopped && !denied && options.current() && !document.hidden)
      timer = window.setTimeout(() => void refresh(), delay);
  };
  const refresh = async () => {
    cancelTimer();
    if (stopped || denied || pending || !options.current() || document.hidden) return;
    pending = true;
    let delay = 60_000;
    try {
      const value = await options.read();
      if (stopped || !options.current()) return;
      failures = 0;
      options.onValue(value);
      const requested = options.nextDelay(value);
      delay = Number.isFinite(requested) ? Math.max(1000, Math.min(60_000, requested)) : 60_000;
    } catch (failure) {
      if (stopped || !options.current()) return;
      denied = failure instanceof EnterpriseError && (failure.status === 401 || failure.status === 403);
      options.onFailure(failure, denied);
      delay = Math.min(10_000, 2000 * 2 ** Math.min(failures++, 3));
    } finally {
      pending = false;
      schedule(delay);
    }
  };
  const visible = () => {
    if (document.hidden) cancelTimer();
    else void refresh();
  };
  document.addEventListener('visibilitychange', visible);
  void refresh();
  return {
    refresh,
    stop: () => {
      stopped = true;
      cancelTimer();
      document.removeEventListener('visibilitychange', visible);
    }
  };
}
