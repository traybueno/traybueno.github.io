/**
 * Keeps a record of every game a person plays in the browser (against a bot, or two people on one screen), move by move, in the same notation as the
 * Bot vs Bot logs (match.js `MatchLog`), so a game can be read, copied or shared the same way. Two places:
 *   - this browser's storage (the last 40 games, newest first; see `savedGames`), shown by the menu's Game log panel and downloadable from there;
 *   - when the page is run from the local dev server (`npm start`), a file per game in web/game-logs/ (see serve.mjs), so the log sits in the project.
 * Nothing here decides anything about the game: it only writes down what was played. Game logs are the player's own data and are not committed (.gitignore).
 */
const KEY = 'fc-games', KEEP = 40;
const LOCAL = typeof location !== 'undefined' && ['localhost', '127.0.0.1'].includes(location.hostname);

/** The saved games in this browser, newest first: `{ id, at, title, seed, mode, over, winner, turns, result, log }`. */
export function savedGames() {
  try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; }
}
/** Save (or update, by id) one game, at the front. Storage may be unavailable (private mode): then nothing is kept here, and the game still plays. */
export function saveGame(entry) {
  const rest = savedGames().filter((e) => e.id !== entry.id);
  try { localStorage.setItem(KEY, JSON.stringify([entry, ...rest].slice(0, KEEP))); } catch { /* storage may be unavailable */ }
  if (LOCAL) fetch('/__game-log', { method: 'POST', headers: { 'content-type': 'text/plain', 'x-game-id': entry.id }, body: entry.log, keepalive: true }).catch(() => {});
}
/** Forget every saved game in this browser (the files in web/game-logs/ are left alone). */
export function clearGames() {
  try { localStorage.removeItem(KEY); } catch { /* storage may be unavailable */ }
}
/** The file name for a game: its id with safe characters only. */
export function gameFileName(id) {
  return `${String(id).replace(/[^A-Za-z0-9._-]/g, '-')}.txt`;
}
