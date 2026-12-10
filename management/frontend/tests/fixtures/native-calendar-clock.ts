import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, realpath, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export const calendarEnabled = () => process.env.MANAGEMENT_NATIVE_CALENDAR === 'true';
export const scheduledCalendar = () => process.env.MANAGEMENT_NATIVE_CALENDAR_SCENARIO === 'SCHEDULED_BUDGET_CYCLE';

/** Owned, explicit test dependency. Never changes a production Clock or the host clock. */
export class NativeCalendarClock {
  readonly boundary: string;
  readonly before: string;
  readonly after: string;
  offsetMs = 0;
  constructor(private readonly root: string) {
    const now = new Date();
    const shanghai = new Date(now.getTime() + 8 * 3_600_000);
    const nextMonth = shanghai.getUTCMonth() + 1;
    const monthStart = (month: number) => Date.UTC(shanghai.getUTCFullYear(), month, 1) - 8 * 3_600_000;
    // Allow time for the owned database and bundled maintenance before the
    // native 597–605 second interval and initial stagger start.
    const leadMs = (scheduledCalendar() ? 620 : 1800) * 1000;
    const next = monthStart(nextMonth);
    // Keep the owned clock ahead of real time so freshly issued test certificates are valid.
    const boundary = next - now.getTime() > leadMs + 60_000 ? next : monthStart(nextMonth + 1);
    this.boundary = new Date(boundary).toISOString();
    this.before = new Date(boundary - leadMs).toISOString();
    this.after = new Date(boundary + 1000).toISOString();
  }
  async prepare() {
    if (!calendarEnabled() || process.env.MANAGEMENT_NATIVE_BUDGET_CYCLE !== 'true')
      throw new Error('Explicit native calendar and budget cycle fixture required');
    const dependency = process.env.MANAGEMENT_NATIVE_CALENDAR_CLOCK_ROOT;
    if (!dependency) throw new Error('Build the pinned calendar clock test dependency first');
    const path = await realpath(dependency);
    const pins = JSON.parse(
      await readFile(new URL('../../../testing/native-calendar-clock-packages.json', import.meta.url), 'utf8')
    );
    const manifest = JSON.parse(await readFile(join(path, 'manifest.json'), 'utf8'));
    if (
      manifest.kind !== 'DASWORK_OWNED_CALENDAR_CLOCK_V1' ||
      manifest.architecture !== pins.architecture ||
      JSON.stringify(manifest.packages) !== JSON.stringify(pins.packages)
    )
      throw new Error('Unreviewed calendar clock dependency');
    for (const libc of ['glibc', 'musl']) {
      const sha = createHash('sha256')
        .update(await readFile(join(path, libc, 'libfaketimeMT.so.1')))
        .digest('hex');
      if (sha !== manifest.libraries?.[libc]) throw new Error('Calendar clock library differs from its manifest');
    }
    await mkdir(join(this.root, 'calendar'), { mode: 0o755 });
    await this.set(this.before);
    return { root: path, dependency: manifest };
  }
  async set(at: string) {
    if (at !== this.before && at !== this.after) throw new Error('Only the owned month crossing phases are allowed');
    if (scheduledCalendar() && this.offsetMs !== 0) throw new Error('Scheduled calendar offset is set only at startup');
    const path = join(this.root, 'calendar', 'current-time');
    const temporary = path + '.' + randomUUID();
    // The database/Redis processes run as non-root users in their own containers.
    this.offsetMs = Date.parse(at) - Date.now();
    await writeFile(temporary, '+' + (this.offsetMs / 1000).toFixed(3) + '\n', { mode: 0o644 });
    await rename(temporary, path);
    // Keep cached clock reads for Netty/JVM performance. This short settling delay
    // is not a phase guarantee; the live native guard waits for its observed phase.
    await new Promise(resolve => setTimeout(resolve, 1200));
  }
  now() {
    return Date.now() + this.offsetMs;
  }
}
