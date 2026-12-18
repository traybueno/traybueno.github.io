/**
 * The page's side of botworker.js. `createBots(players)` (the same list the worker takes) gives `{ move(game), stop() }`: `move` is a promise of the
 * move for the player whose turn it is. Asking again about the same position returns the same promise, so a game paused while its bot was thinking plays
 * the move it had chosen. `stop` ends the thread (a new game, or leaving). Where a worker cannot run, the bot thinks on the page as it used to.
 */
import { makeBot, PROFILES } from './bot.js?v=f54bb1c';
import { viewFor, isExposureMode } from '../../src/index.js?v=f54bb1c';
import { createSampler } from './sampled-view.js?v=f54bb1c';

export function createBots(players, spawn = () => new Worker(new URL('./botworker.js?v=f54bb1c', import.meta.url), { type: 'module' })) {
  let worker = null, local = null, next = 0, asked = null;
  const waiting = new Map();
  const samples = players.map(p => p && createSampler(p.seed));
  const here = (game) => { local ??= players.map((p) => p && makeBot(PROFILES[p.profileId], p.seat, p.seed)); return local[game.turn].move(game); };
  /** The worker failed to load or died: answer what is waiting, and everything after, on the page. */
  const fall = (e) => {
    console.warn('Bot worker unavailable; the bot thinks on the page.', e?.message ?? e);
    worker?.terminate(); worker = null;
    for (const { game, ok, fail } of waiting.values()) try { ok(here(game)); } catch (err) { fail(err); }
    waiting.clear();
  };
  try {
    worker = spawn();
    worker.onmessage = ({ data }) => { const w = waiting.get(data.id); if (!w) return; waiting.delete(data.id); if (data.error) w.fail(new Error(data.error)); else w.ok(data.move); };
    worker.onerror = fall;
    worker.postMessage({ players });
  } catch (e) { fall(e); }
  return {
    move(game) {
      if (asked?.game === game) return asked.move;
      const state = isExposureMode(game.settings?.mode) ? samples[game.turn](viewFor(game, game.turn)) : game;
      const move = new Promise((ok, fail) => {
        if (!worker) { try { ok(here(state)); } catch (e) { fail(e); } return; }
        const id = ++next;
        waiting.set(id, { game: state, ok, fail });
        worker.postMessage({ id, seat: game.turn, game: state });
      });
      asked = { game, move };
      return move;
    },
    stop() { worker?.terminate(); worker = null; waiting.clear(); },
  };
}
