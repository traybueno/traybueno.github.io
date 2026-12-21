/**
 * The bots on a thread of their own, so the table keeps animating while one thinks (a Warlock takes a couple of seconds). The page sends
 * `{ players: [{ profileId, seat, seed } | null, ...] }` once, then `{ id, seat, game }` for each move; the answer is `{ id, move }` or `{ id, error }`.
 * The bots live here for the whole game, so their random numbers and planned turn carry over from move to move. botclient.js is the page's side.
 */
import { makeBot, PROFILES } from './bot.js?v=47f5dd9';

let bots = [];
onmessage = ({ data }) => {
  if (data.players) { bots = data.players.map((p) => p && makeBot(PROFILES[p.profileId], p.seat, p.seed)); return; }
  try { postMessage({ id: data.id, move: bots[data.seat].move(data.game) }); } catch (e) { postMessage({ id: data.id, error: String(e?.stack || e) }); }
};
