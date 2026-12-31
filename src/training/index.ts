/**
 * PvP Skills Trainer — public API.
 *
 * Quick start (offline sandbox):
 * ```ts
 * const trainer = new PvpTrainer();
 * trainer.start({ drillId: 'aim', difficulty: 2 });
 * setInterval(() => trainer.tick(), 50);
 * ```
 *
 * Quick start (live server):
 * ```ts
 * const setup = createLiveTraining(bot, { student: 'YourName' });
 * const trainer = new PvpTrainer({ trainer: setup.trainer, student: setup.student, opponent: setup.opponent });
 * trainer.start({ drillId: 'shield', difficulty: 3 });
 * ```
 */
export * from './types';
export * from './geometry';
export * from './metrics';
export * from './opponents';
export * from './drill';
export * from './engine';
export * from './sandbox';
export * from './storage';
export * from './progression';
export * from './recommend';
export * from './custom';
export * from './trainer';
export * from './realbot';
export * from './server';
export * from './drills';
export { DASHBOARD_HTML } from './ui';
