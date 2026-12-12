import { PgBoss } from "pg-boss";
import type { Logger } from "../../lib/logger.ts";

export type IngestHandler = (versionId: string, attempt: { isLast: boolean }) => Promise<void>;

/** Ingestion jobs carry only a version id: never document text. */
export interface IngestQueue {
  enqueue(versionId: string): Promise<string | null>;
  cancel(jobIds: string[]): Promise<void>;
  start(handler: IngestHandler): Promise<void>;
  stop(): Promise<void>;
}

const QUEUE = "ingest";
const RETRY_LIMIT = 2;

/** Postgres-backed queue (pg-boss): no extra service, and jobs survive restarts. */
export class PgBossQueue implements IngestQueue {
  private readonly boss: PgBoss;
  private readonly log: Logger;
  private ready: Promise<void> | undefined;

  constructor(databaseUrl: string, log: Logger) {
    this.boss = new PgBoss({ connectionString: databaseUrl, max: 4 });
    this.boss.on("error", (err: unknown) => {
      log.error({ err }, "queue error");
    });
    this.log = log;
  }

  private init() {
    this.ready ??= (async () => {
      await this.boss.start();
      await this.boss.createQueue(QUEUE, {
        retryLimit: RETRY_LIMIT,
        retryDelay: 15,
        retryBackoff: true,
        expireInSeconds: 30 * 60,
        retentionSeconds: 24 * 60 * 60,
      });
    })();
    return this.ready;
  }

  async enqueue(versionId: string) {
    await this.init();
    return this.boss.send(QUEUE, { versionId });
  }

  async cancel(jobIds: string[]) {
    if (jobIds.length === 0) return;
    await this.init();
    try {
      await this.boss.cancel(QUEUE, jobIds);
    } catch (err) {
      // Completed jobs can't be cancelled; that's fine.
      this.log.debug({ err }, "cancel skipped");
    }
  }

  async start(handler: IngestHandler) {
    await this.init();
    await this.boss.work<{ versionId: string }>(
      QUEUE,
      { localConcurrency: 1, pollingIntervalSeconds: 2 },
      async (jobs) => {
        for (const job of jobs)
          await handler(job.data.versionId, { isLast: job.retryCount >= RETRY_LIMIT });
      },
    );
  }

  async stop() {
    if (this.ready) await this.boss.stop({ graceful: true, timeout: 20_000 });
  }
}

/** Test queue: holds jobs in memory and runs them, in order, when `drain()` is awaited. */
export class InlineQueue implements IngestQueue {
  private handler: IngestHandler | undefined;
  private held: string[] = [];
  private seq = 0;

  enqueue(versionId: string) {
    this.held.push(versionId);
    this.seq++;
    return Promise.resolve(`inline-${String(this.seq)}`);
  }

  cancel() {
    return Promise.resolve();
  }

  start(handler: IngestHandler) {
    this.handler = handler;
    return Promise.resolve();
  }

  stop() {
    return Promise.resolve();
  }

  /** Remove held jobs without running them (tests that run ingestion by hand, in a chosen order). */
  discard() {
    const ids = this.held;
    this.held = [];
    return ids;
  }

  async drain() {
    const handler = this.handler;
    if (!handler) throw new Error("queue not started");
    while (this.held.length) {
      const next = this.held.shift();
      if (next) await handler(next, { isLast: true });
    }
  }
}
