/**
 * mediasoup Worker Pool.
 * Creates one Worker per CPU core with round-robin selection and auto-respawn.
 */
import * as mediasoup from 'mediasoup';
import * as os from 'os';
import { logger } from '../shared/logger';
import { config } from '../shared/config';

const workers: mediasoup.types.Worker[] = [];
let workerIndex = 0;

export async function initWorkerPool(): Promise<void> {
  const numWorkers = os.cpus().length;
  for (let i = 0; i < numWorkers; i++) {
    await spawnWorker();
  }
  logger.info({ service: 'sfu', message: `WorkerPool: spawned ${numWorkers} workers` });
}

async function spawnWorker(): Promise<void> {
  try {
    const worker = await mediasoup.createWorker({
      logLevel: 'warn',
      rtcMinPort: config.RTC_MIN_PORT,
      rtcMaxPort: config.RTC_MAX_PORT,
    });

    worker.on('died', () => {
      logger.error({ service: 'sfu', message: `Worker pid=${worker.pid} died, respawning in 500ms` });
      const idx = workers.indexOf(worker);
      if (idx !== -1) workers.splice(idx, 1);
      setTimeout(() => { spawnWorker().catch(() => {}); }, 500);
    });

    workers.push(worker);
    logger.info({ service: 'sfu', message: `Worker spawned: pid=${worker.pid}` });
  } catch (err) {
    logger.error({ service: 'sfu', message: 'Failed to spawn worker', error: err });
  }
}

export function getNextWorker(): mediasoup.types.Worker {
  if (workers.length === 0) throw new Error('No mediasoup workers available');
  const worker = workers[workerIndex % workers.length];
  workerIndex = (workerIndex + 1) % workers.length;
  return worker;
}

export function getWorkers(): mediasoup.types.Worker[] {
  return [...workers];
}

export function getWorkerCount(): number {
  return workers.length;
}

// Backward-compatible class-style export for code that uses workerPool.initWorkerPool()
export const workerPool = {
  initWorkerPool,
  getNextWorker,
  getWorkers,
  get size() { return workers.length; },
};
