/**
 * Where everything sits on the table. Pure: takes what `viewFor(game, viewer)` returns and says where each card goes, in world units on the
 * table plane (x to the right, z toward the viewer, y up). It reads state and never decides anything about the rules.
 *
 * The table is always drawn from the viewer's side: the viewer's own cards are the near half (z > 0), upright; the other player's are the far half,
 * turned 180 degrees. `side` is +1 for the near seat and -1 for the far one, and every owner-relative number below is multiplied by it, so the far
 * half is the near half turned about the table's centre.
 */
export const CARD_W = 3.1, CARD_H = 4.65;                 // a full-size card (art is 2:3)
export const BOARD_SCALE = 0.92;                          // cards on the table are a little smaller than a card in the hand
export const CHAIN_SCALE = 0.78;                          // and Chain cards a little smaller still
export const TABLE = { w: 41, d: 30 };                    // the table plane
export const VIEW = { w: 40.6, zMin: -14.2, zMax: 14.9 }; // what the camera frames: the table and the viewer's hand, which sits a little past the near edge
// On a phone held sideways (web/src/phone.js) the camera frames closer, so the cards are as large as the short screen allows: the other player's hand
// (backs) only shows its near edge, and the viewer's hand, larger, runs a little off the bottom like cards held low (a held finger shows any card big).
// The phone's camera fits this box into the screen left of the column of buttons (phone.js phoneArea), so the table runs edge to edge.
export const PHONE_VIEW = { w: 37, zMin: -10.4, zMax: 13.6 };

const FIELD_Z = 4.4, HEART_Z = 4.9;                       // the row of cards, the Heart a little nearer the owner
// The viewer's hand rests a little below the near edge, every card readable. The other player's hand sits past the far edge.
const DESK_HAND = { z: 12.5, lift: 1.1, scale: 1.12 }, PHONE_HAND = { z: 11.9, lift: 1.1, scale: 1.5 };
let HAND = DESK_HAND;
/** The phone layout (a larger hand), or the normal one. Only web/src/phone.js mode turns it on. */
export const setPhoneHand = (on) => { HAND = on ? PHONE_HAND : DESK_HAND; };
const FAR_HAND = { z: 13.7, lift: 1.0, scale: 1 };
const DECK = { x: 15.6, z: 8.4 }, DISCARD = { x: 15.6, z: 3.2 };
const CHAIN = { x: 15.2, z0: 2.3, dz: 4.1 };                // the three Chain slots: clear of the centre line above and of the frame below
const ROW_GAP = 0.75, ROW_REACH = 11.2;                   // space between neighbours in the row, and how far the row may reach to either side
export const NUMERALS = ['I', 'II', 'III'];

/** Drop zones, in table coordinates for the given side (+1 near, -1 far): the field a creature is deployed onto, and a discard pile. */
export const fieldZone = (side) => ({ x: 0, z: side * 4.5, w: 25, d: 7.4 });
export const pileZone = (side) => ({ x: -side * DISCARD.x, z: side * DISCARD.z, w: CARD_W * BOARD_SCALE + 0.9, d: CARD_H * BOARD_SCALE + 0.9 });
export const slotRect = (s) => ({ x: s.x, z: s.z, w: CARD_W * CHAIN_SCALE, d: CARD_H * CHAIN_SCALE });

/** Where a hand or a draw pile is, as a placement for the given side (+1 near, -1 far): where cards come from when they are drawn or played. */
export const handSpot = (side) => { const H = side > 0 ? HAND : FAR_HAND; return { x: 0, y: H.lift, z: side * H.z, yaw: side > 0 ? 0 : Math.PI, spin: 0, scale: H.scale, face: 1, dim: false }; };
export const deckSpot = (side) => ({ x: -side * DECK.x, y: 0.3, z: side * DECK.z, yaw: side > 0 ? 0 : Math.PI, spin: 0, scale: BOARD_SCALE, face: 0, dim: false });

const jitter = (id, n) => { let h = 2166136261; for (const ch of id + n) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return ((h >>> 0) / 4294967296) * 2 - 1; };

/**
 * Placement of one card: `x y z` is its centre, `yaw` turns it about the vertical (pi for the far side), 
 * `face` is 1 for a card that faces the camera (a card in the hand, or one lifted out of the table to be read) and 0 for one lying on the table; `depth` is how many cards lie above it in a pile.
 * `spin` turns it on the table about its own centre (a spent creature is turned a quarter, clockwise from its owner's seat), `scale`, `dim` for a
 * spent card. `key` is null for a hidden card, drawn as a card back.
 */
const place = (c, side, p) => ({ id: c.id, key: c.key ?? null, owner: c.owner, zone: 'field', face: 0, depth: 0, yaw: side > 0 ? 0 : Math.PI, spin: 0, scale: BOARD_SCALE, dim: false, ...p });

/** A Guardian sits upright on the card it guards, shifted to the right of it so the guarded card's art stays in view. A spent one is turned sideways, so it sits further out. */
const guardOffset = (g, j) => (g.spent ? 1.6 : 1.1 + j * 0.7);
const guardHalf = (g) => (g.spent ? CARD_H : CARD_W) * BOARD_SCALE / 2;

const GAP = { id: '·gap', gap: true };                    // a place held open in a row for a card that is being carried over it

/**
 * A player's row from left to right, the Heart among it: the order they were kept in (`kept`, ids) with whatever is new added at the end that has fewer
 * cards, and whatever has left taken out. With nothing kept the first card goes left of the Heart, the next right of it, and so on outward.
 */
function sequence(row, heart, kept) {
  const all = new Map([...row, heart].filter(Boolean).map((c) => [c.id, c]));
  const seq = (kept ?? []).filter((id) => all.has(id)).map((id) => all.get(id));
  if (heart && !seq.includes(heart)) seq.splice(seq.length >> 1, 0, heart);
  for (const c of row) {
    if (seq.includes(c)) continue;
    const at = heart ? seq.indexOf(heart) : seq.length >> 1;
    if (at <= seq.length - at - (heart ? 1 : 0)) seq.unshift(c); else seq.push(c);
  }
  return seq;
}

/**
 * `order`: for each player, the ids of their row from left to right, as they last stood (where the player put each card). `gap`: { owner, index } holds a
 * place open at that position of the owner's row. `push`: { owner, ids } shows those Chain spells of the owner's one slot further down (First Light: where an
 * insertion would slide them; the ids come from the engine's wind move, `pushes`). The result's `rows` gives each player's row as it now stands: [{ id, x }] left to right, `x` as the owner sees it.
 */
export function layout(view, viewer, { gather = null, order = null, gap = null, held = null, push = null } = {}) {
  const cards = [], slots = [], numerals = [], rows = [[], []];
  for (const P of view.players) {
    const side = P.idx === viewer ? 1 : -1;
    const at = (x, z) => ({ x: x * side, z: z * side });             // owner-relative to table: the far side is the near side turned about the centre

    // Guardians that guard a card in play sit on that card; they take no place in the row.
    const inPlayIds = new Set([...P.hearts, ...P.field].map((c) => c.id));
    const guardsAt = (g) => g.key === 'guardian' && g.guards && inPlayIds.has(g.guards);
    const guards = P.field.filter(guardsAt), row = P.field.filter((c) => !guardsAt(c)), heart = P.hearts[0];
    const guardiansOn = (id) => guards.filter((g) => g.guards === id);
    const half = (c) => (c.spent ? CARD_H : CARD_W) * BOARD_SCALE / 2;                     // a spent card is turned, so it is wider
    const over = (c) => Math.max(0, ...guardiansOn(c.id).map((g, j) => guardOffset(g, j) + guardHalf(g) - half(c)));   // how far its Guardians reach past its right edge

    // The row. The rest stand either side of the Heart in the order the player put them (a card dropped on the field goes where it was
    // dropped), and the whole row is then centred. Each card is placed clear of its neighbour and of the Guardians resting on it; if the row would reach too far, it is squeezed evenly.
    const seq = sequence(row, heart, order?.[P.idx]), open = gap && gap.owner === P.idx ? Math.max(0, Math.min(seq.length, gap.index)) : -1;
    const standing = [...seq];                                                          // (the Heart's place among them, before a gap is held open)
    if (open >= 0) seq.splice(open, 0, GAP);
    const at0 = heart ? seq.indexOf(heart) : seq.length >> 1;
    const lefts = seq.slice(0, at0).reverse(), rights = seq.slice(heart ? at0 + 1 : at0);      // each from the Heart outward
    const sz = (c) => (c.gap ? CARD_W * BOARD_SCALE / 2 : half(c));
    const x = new Map();
    if (heart) x.set(heart.id, 0);
    let right = heart ? half(heart) + over(heart) : 0, left = heart ? -half(heart) : 0;
    for (const c of rights) { const px = right + ROW_GAP + sz(c); x.set(c.id, px); right = px + sz(c) + (c.gap ? 0 : over(c)); }
    for (const c of lefts) { const px = left - ROW_GAP - sz(c) - (c.gap ? 0 : over(c)); x.set(c.id, px); left = px - sz(c); }
    // The whole row is centred on the table, so it stays even however many cards stand on either side of the Heart: when cards leave one side, the rest
    // slide over to fill the room (the Heart with them), and nothing is pushed together while there is space. Cards keep the order the player put them in.
    const mid = (right + left) / 2;
    for (const [id, px] of x) x.set(id, px - mid);
    const squeeze = Math.min(1, ROW_REACH / Math.max((right - left) / 2, 1));
    rows[P.idx] = standing.map((c) => ({ id: c.id, x: x.get(c.id) * squeeze }));
    const spot = new Map();                                                            // card id -> its centre
    for (const c of [heart, ...row].filter(Boolean)) {
      const s = at(x.get(c.id) * squeeze, c.key === 'heart' ? HEART_Z : FIELD_Z); spot.set(c.id, s);
      cards.push(place(c, side, { ...s, y: 0.05, spin: c.spent ? -Math.PI / 2 : 0, dim: !!c.spent }));
    }
    for (const g of guards) {
      const j = guardiansOn(g.guards).indexOf(g), t = spot.get(g.guards);
      cards.push(place(g, side, { x: t.x + side * guardOffset(g, j), z: t.z - side * 0.7, y: 0.16 + j * 0.1, spin: g.spent ? -Math.PI / 2 : 0, dim: !!g.spent }));
    }

    // The hand, fanned along the near (or far) edge. The viewer's own hand is raised, leans back toward them and is a little larger, so it reads as
    // the cards in their hand rather than cards on the table; the other seat's hand is the same, as backs, a little smaller.
    const H = side > 0 ? HAND : FAR_HAND;
    const hand = gather?.length ? P.hand.filter((c) => c.id !== held) : P.hand;        // a Kiss that is cast has left the hand: the rest close up
    const n = hand.length, step = Math.min(3.5 * H.scale, n > 1 ? 16 / (n - 1) : 4);
    hand.forEach((c, i) => {
      const t = i - (n - 1) / 2;
      cards.push(place(c, side, { zone: 'hand', face: 1, order: i, ...at(t * step, H.z + 0.08 * t * t), y: H.lift + i * 0.08, spin: -t * 0.06, scale: H.scale }));
    });
    if (hand !== P.hand) for (const c of P.hand) if (c.id === held) cards.push(place(c, side, { zone: 'hand', face: 1, ...at(0, H.z), y: H.lift, scale: H.scale }));   // (set out by `gathered`)

    // The draw pile (backs) and the discard pile (faces, the last card on top), each a little untidy so it reads as a stack.
    P.deck.forEach((c, i) => cards.push(place(c, side, { zone: 'deck', top: i === P.deck.length - 1, depth: P.deck.length - 1 - i, ...at(-DECK.x + jitter(c.id, 'x') * 0.025, DECK.z + jitter(c.id, 'z') * 0.025), y: 0.04 + i * 0.04, spin: jitter(c.id, 's') * 0.008 })));
    P.discard.forEach((c, i) => cards.push(place(c, side, { zone: 'discard', top: i === P.discard.length - 1, depth: P.discard.length - 1 - i, ...at(-DISCARD.x + jitter(c.id, 'x') * 0.03, DISCARD.z + jitter(c.id, 'z') * 0.03), y: 0.04 + i * 0.04, spin: jitter(c.id, 's') * 0.012 })));

    // The Chain: three numbered slots, nearest the middle of the table first. Slot I resolves first.
    for (let k = 0; k < 3; k++) {
      const s = at(CHAIN.x, CHAIN.z0 + CHAIN.dz * k);
      slots.push({ owner: P.idx, index: k, ...s, yaw: side > 0 ? 0 : Math.PI, scale: CHAIN_SCALE });
      numerals.push({ text: NUMERALS[k], x: s.x - 2.6, z: s.z });
      const shown = (x, i) => (x.slot ?? i) + (push?.owner === P.idx && push.ids.includes(x.id) ? 1 : 0);
      const c = P.chain.find((x, i) => shown(x, i) === k);      // Warlock mode: a spell keeps its slot, so a slot can be empty above a full one
      if (c) cards.push(place(c, side, { zone: 'chain', ...s, y: 0.05, scale: CHAIN_SCALE }));
    }
  }
  if (gather?.length) gathered(cards, gather, held);
  return { cards, slots, numerals, rows };
}

/**
 * The cards a Witch's Kiss can take, brought up out of the piles and Chains they lie in and laid out as a clean grid, face up and raised over the table
 * (below the prompt on the middle line), so every one can be seen and one tapped: nothing overlaps, however many there are. They are in the order given, and the
 * groups (their Chain, their pile, your Chain, your pile) follow one another with a little extra room between them, the opponent's first (nearest the top). The cards are as large as the room allows. They
 * keep their zone: only where they are drawn changes. The Kiss itself (`held`), already cast, is held up above them.
 */
export const GRID = { w: 36, top: -4.2, bottom: 10, gap: 0.3, between: 0.9 };
function gathered(cards, ids, held) {
  const at = new Map(cards.map((c, i) => [c.id, i])), list = ids.filter((id) => at.has(id)).map((id) => cards[at.get(id)]);
  const group = (c) => `${c.owner}:${c.zone}`;
  // Cards flow along a line and wrap; a little extra room marks where one group ends and the next begins. Larger cards are tried first.
  const flow = (s) => {
    const cw = CARD_W * s + GRID.gap, lines = [[]]; let used = 0;
    list.forEach((c, i) => {
      const extra = i && group(c) !== group(list[i - 1]) ? GRID.between * s : 0, need = (lines.at(-1).length ? extra : 0) + cw;
      if (lines.at(-1).length && used + need > GRID.w) { lines.push([]); used = 0; }
      const first = !lines.at(-1).length; used += first ? cw : need; lines.at(-1).push({ c, extra: first ? 0 : extra });
    });
    return { s, cw, lines };
  };
  let f = flow(1); for (const s of [1, 0.9, 0.8, 0.72, 0.65, 0.58, 0.52, 0.46]) { f = flow(s); if (f.lines.length * (CARD_H * s + GRID.gap) <= GRID.bottom - GRID.top) break; }
  const ch = CARD_H * f.s + GRID.gap, z0 = (GRID.top + GRID.bottom) / 2 - (f.lines.length * ch) / 2 + ch / 2;
  let i = 0;
  f.lines.forEach((line, r) => {
    const width = line.reduce((w, e) => w + f.cw + e.extra, 0); let x = -width / 2;
    for (const { c, extra } of line) {
      x += extra; cards[at.get(c.id)] = { ...c, x: x + f.cw / 2, z: z0 + r * ch, y: 1.6 + i++ * 0.02, yaw: 0, spin: 0, face: 1, scale: f.s, dim: false, top: true, depth: 0 }; x += f.cw;
    }
  });
  if (held && at.has(held)) cards[at.get(held)] = { ...cards[at.get(held)], x: 0, z: GRID.top - 4.6, y: 2.4, yaw: 0, spin: 0, face: 1, scale: 0.9, dim: false, top: true, depth: 0 };
}

/** Where a card dropped with its centre at `x` (as its owner sees the table) goes in that owner's row: how many of the cards already there stand to its left. */
export const rowIndexAt = (row, x) => row.filter((e) => e.x < x).length;
