/**
 * Pointer input: drag a card to a target, or tap a card and then a target (the same thing, for touch). Only what the engine offers is ever lit or
 * accepted. A drop on a legal target makes that move (asking a second question in place if the move is not yet complete); a drop anywhere else lets
 * the card go back where it came from.
 */
import { CARDS, isGuarded, locate, cardName, isSlimMode, isWarlockBase } from '../../src/index.js?v=f54bb1c';
import { analyze, dropsOf, nextStep, dropKey, promptFor, gatherOf } from './actions.js?v=f54bb1c';
import { fieldZone, pileZone, slotRect, handSpot } from './layout.js?v=f54bb1c';
import { phone } from './phone.js?v=f54bb1c';

const MOVE_PX = 7;
const PEEK_MS = 260;                                   // on a phone, a finger held this long on a face-up card shows it big (a phone has no hover)
const inRect = (p, r, m = 0.5) => Math.abs(p.x - r.x) <= r.w / 2 + m && Math.abs(p.z - r.z) <= r.d / 2 + m;
const nameOf = (view, id) => { const c = locate(view, id)?.card; return c ? cardName(view, c.key) : 'it'; };
const SLOTS = ['I', 'II', 'III'];
/** First Light: where a wind move puts its spell, and the Chain it leaves, from the engine's move (`pos`, `pushes`, `keys`). */
const landing = (view, m) => `${nameOf(view, m.cardId)} into slot ${SLOTS[m.pos]}${m.pushes.length ? `, sliding ${m.pushes.map((id) => nameOf(view, id)).join(' and ')} down one` : ''}. The Chain will read ${m.keys.split(',').map((k) => cardName(view, k)).join(', ')}.`;

export class Input {
  /** `cb`: { onMove(move), onGather(cardIds | null), onChange(), onPreview(cardKey | null) }. */
  constructor(scene, cb) {
    this.scene = scene; this.cb = cb; this.enabled = true;
    this.ctx = null; this.sources = new Map(); this.buttons = {};
    this.sel = null; this.drops = null; this.drag = null; this.down = null; this.choice = null; this.focus = null; this.hintText = '';
    this.carryY = 1; this.grab = { dx: 0, dz: 0 };
    const el = scene.canvas;
    el.addEventListener('pointerdown', (e) => this.onDown(e));
    el.addEventListener('pointermove', (e) => this.onMove(e));
    el.addEventListener('pointerup', (e) => this.onUp(e));
    el.addEventListener('pointercancel', () => { this.unpeek(this.down); this.reset(); });
    el.addEventListener('pointerleave', () => { this.scene.hover = null; this.cb.onPreview(null); });
    addEventListener('keydown', (e) => { if (e.key === 'Escape') this.cancel(); });
  }

  /** The game changed: what can be done now. Anything half done is dropped. */
  setContext({ view, moves, seat, actors = [] }) {
    this.slim = isSlimMode(view.settings?.mode);
    this.ctx = { view, moves, seat, actors };
    const { sources, buttons } = analyze(view, moves, seat);
    this.sources = sources; this.buttons = this.allButtons = buttons;
    // While a Chain resolves, its head spell is what the moment is about (as is the attacker when a second attack is on offer): it is picked up at once, so a
    // drag onto a target is enough (a Shadow Step has several attackers: they are all marked, and the one dragged is the attacker). An instant in the hand can still be picked instead, by tapping it.
    // Warlock-Slim picks no spell up by itself: ready creatures act between spells, so a tap on one must pick it, never aim the spell at it.
    const leads = (ms) => ms.some((m) => (view.phase === 'chain' && !this.slim && !m.cardId && m.type !== 'cast' && m.type !== 'shadow') || (view.phase === 'bonus' && m.bonus));
    this.auto = [...sources].find(([, ms]) => leads(ms))?.[0] ?? null;
    this.reset();
  }
  reset() {
    this.scene.drag = null; this.scene.hover = null; this.scene.press = null;
    this.sel = null; this.drops = null; this.drag = null; this.down = null; this.choice = null; this.focus = null;
    this.buttons = this.allButtons ?? this.buttons;
    this.scene.setGap(this.seat, null); this.scene.setPush?.(this.seat, null);
    this.gathered = null; this.cb.onGather(null);
    if (this.auto && this.sources.has(this.auto)) this.pick(this.auto);       // the card the moment is about cannot be put down
    this.refresh();
  }
  cancel() { if (this.gathered) return;                                 // a Witch's Kiss that is cast cannot be taken back: one of its cards has to be chosen
    if (this.sel || this.choice || this.drag) { this.sound('return', this.sel ?? this.drag); this.reset(); } }
  /** A card sound (sound.js), placed left or right by where card `id` is. */
  sound(name, id) { const c = id && this.scene.cards.get(id); this.scene.sound?.play(name, { pan: (c?.s.x.x ?? 0) / 20 }); }
  get seat() { return this.ctx?.seat; }

  // ---- what the pointer is over -----------------------------------------------------------------------------------------------------------
  sourceAt(ndc) { for (const h of this.scene.cardsAt(ndc)) if (this.sources.has(h.card.id)) return h.card.id; return null; }
  slotOf(drop) { return this.scene.layout.slots.find((s) => s.owner === drop.owner && s.index === drop.index); }
  /** The table rectangle of a drop that is not a card. */
  rectOf(drop) { return drop.type === 'slot' ? slotRect(this.slotOf(drop)) : drop.type === 'pile' ? pileZone(drop.owner === this.seat ? 1 : -1) : fieldZone(1); }
  /** A drop was accepted: a quick flash on what it landed on. */
  landed(key) {
    const { drop } = this.drops.get(key);
    if (drop.type === 'card') this.scene.flash(drop.id); else this.scene.overlay.pulse({ rect: this.rectOf(drop) });
  }
  /** The drop key under the pointer, among the places the selected card can go (cards first, then Chain slots, discard piles, the field). */
  targetAt(ndc, skip = null) {
    if (!this.drops) return null;
    for (const h of this.scene.cardsAt(ndc, skip)) { const k = dropKey.card(h.card.id); if (this.drops.has(k)) return k; }
    const pt = this.scene.pointAt(ndc, 0.05); if (!pt) return null;
    for (const order of ['slot', 'pile', 'field']) for (const [key, { drop }] of this.drops) {
      if (drop.type !== order) continue;
      if (inRect(pt, this.rectOf(drop))) return key;
    }
    return null;
  }
  /** While a second choice is open: the option under the pointer, as the moves it leaves. */
  optionAt(ndc) {
    const st = this.choice.step;
    if (st.kind === 'via') return null;                                   // answered with a button
    for (const h of this.scene.cardsAt(ndc)) {
      if (st.kind === 'arrange') { if (h.card.id === this.choice.src) return [st.keep]; if (st.others.includes(h.card.id)) return [st.swap]; }
      else { const o = st.options.find((x) => x.id === h.card.id); if (o) return o.moves; }
    }
    return null;
  }

  // ---- pointer events ---------------------------------------------------------------------------------------------------------------------
  onDown(e) {
    if (!this.enabled || !this.ctx) return;
    this.scene.canvas.setPointerCapture?.(e.pointerId);
    const ndc = this.scene.ndc(e);
    this.down = { x: e.clientX, y: e.clientY, src: this.sourceAt(ndc) };
    if (this.down.src) this.sound('grab', this.down.src);               // the card is taken the moment it is pressed
    this.scene.press = this.down.src;                                    // the card dips a little under the press
    if (phone && e.pointerType !== 'mouse') this.peekAt(ndc, e.clientX);
  }
  /**
   * A phone: a finger held still on a face-up card shows it big, at the side away from the finger, until it is lifted. Letting go after reading
   * does nothing else (no tap is made); moving the finger hides it and carries the card as usual.
   */
  peekAt(ndc, px) {
    const top = this.scene.cardsAt(ndc)[0]; if (!top?.card.key) return;
    const down = this.down, key = top.card.key, right = px < innerWidth * 0.45;
    down.peek = setTimeout(() => { if (this.down === down && !this.drag) { down.peeked = true; this.cb.onPreview(key, right); } }, PEEK_MS);
  }
  /** The held card is let go of, or the finger moved off to carry it: the big copy goes. */
  unpeek(down) { if (!down?.peek) return; clearTimeout(down.peek); down.peek = null; if (down.peeked) this.cb.onPreview(null); }
  onMove(e) {
    if (!this.enabled || !this.ctx) return;
    const ndc = this.scene.ndc(e);
    const touch = phone && e.pointerType !== 'mouse';
    if (touch && this.down?.peek && Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) > MOVE_PX) { this.unpeek(this.down); this.down.peeked = false; }
    if (this.down?.src && !this.drag && !this.choice && Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) > MOVE_PX) this.startDrag(this.down.src, ndc);
    if (this.drag) {
      this.carry(ndc);
      const f = this.targetAt(ndc, this.drag); if (f !== this.focus) { this.focus = f; this.refresh(); }
      this.makeRoom(f, this.scene.drag?.x);
      return;
    }
    this.hover(ndc, touch);
  }
  onUp(e) {
    if (!this.enabled || !this.ctx || !this.down) return;
    const down = this.down, ndc = this.scene.ndc(e); this.down = null;
    this.scene.press = null;
    this.unpeek(down);
    if (this.drag) return this.drop(ndc);
    if (down.peeked) return;                                             // the card was held to be read: that is all
    const touch = phone && e.pointerType !== 'mouse', before = { sel: this.sel, choice: this.choice }, top = touch ? this.scene.cardsAt(ndc)[0]?.card : null;
    this.click(ndc, down.src);
    if (touch) this.tapPreview(top, before, e.clientX);
  }
  /**
   * A phone has no hover, so a tap shows the big copy instead: of the card just picked up, or of any face-up card tapped while nothing was picked (to
   * read it). A tap that plays a move or puts a card back shows nothing; tapping the big copy puts it away (ui.js).
   */
  tapPreview(top, before, px) {
    const picked = top?.key && this.sel === top.id && before.sel !== top.id;
    const looked = top?.key && !before.sel && !before.choice && !this.sel && !this.choice;
    this.cb.onPreview(picked || looked ? top.key : null, px < innerWidth * 0.4);
  }

  hover(ndc, touch = false) {
    const top = this.scene.cardsAt(ndc)[0];
    const overSlot = this.sel && !this.choice && this.targetAt(ndc, this.sel)?.startsWith('slot:');      // a spell held over a Chain slot: the slot is the point, so no big copy of the spell in it (First Light slides that spell away)
    if (!touch) this.cb.onPreview(overSlot ? null : top?.card.key ?? null);              // a big copy of whatever face-up card the pointer is on (a finger on a phone holds still instead: peekAt)
    this.scene.hover = top && top.card.key ? { id: top.card.id } : null;      // any face-up card: a small lift, and its preview
    let useful = !!this.sourceAt(ndc);
    if (this.choice) useful = !!this.optionAt(ndc); else if (this.sel) useful = useful || !!this.targetAt(ndc, this.sel);
    this.scene.canvas.style.cursor = useful ? 'pointer' : 'default';
    const f = this.choice ? (this.optionAt(ndc) ? 'opt' : null) : this.sel ? this.targetAt(ndc, this.sel) : null;
    if (f !== this.focus && (this.choice || this.sel)) { this.focus = f; this.refresh(); }
    if (this.sel && !this.choice) this.makeRoom(f, this.scene.pointAt(ndc)?.x);       // a card picked up by a tap: the row opens under the pointer
  }
  /** Where a creature would stand if dropped on the field at `x`: the row opens a gap there (and closes again anywhere else). */
  makeRoom(key, x) {
    const d = key && this.drops?.get(key), deploys = d && d.drop.type === 'field' && d.moves.some((m) => m.type === 'deploy');
    this.scene.setGap(this.seat, deploys ? x : null);
    this.scene.setPush?.(this.seat, d && d.drop.type === 'slot' ? d.moves.find((m) => m.type === 'wind')?.pushes ?? null : null);      // First Light: an occupied slot slides its spells down to show where they will stand
  }
  /** The card is about to be played at `x` on the field: remember where, so it stands there. */
  placed(move, id, x) { if (move.type === 'deploy' && move.dest === 'open' && x !== undefined) this.scene.placing = { owner: this.seat, id, x }; }

  startDrag(id, ndc) {
    this.select(id);
    if (this.gathered) { this.down = null; return; }                    // a Witch's Kiss is cast by picking it up: it is held up, its cards are laid out, and one is clicked
    this.drag = id; this.scene.hover = null; this.scene.press = null; this.cb.onPreview(null);
    // The card is carried by the point it was grabbed at, a little above where it lay, and does not jump to the pointer.
    const c = this.scene.cards.get(id); this.carryY = Math.max(0.9, c.s.y.x);
    const p = this.scene.pointAt(ndc, this.carryY); this.grab = p ? { dx: c.s.x.x - p.x, dz: c.s.z.x - p.z } : { dx: 0, dz: 0 };
    this.carry(ndc);
  }
  carry(ndc) { const p = this.scene.pointAt(ndc, this.carryY); if (p) this.scene.drag = { id: this.drag, x: p.x + this.grab.dx, y: this.carryY, z: p.z + this.grab.dz }; }
  drop(ndc) {
    const id = this.drag, key = this.targetAt(ndc, id), x = this.scene.drag?.x, at = this.scene.drag && { x: this.scene.drag.x, z: this.scene.drag.z };      // (the card's centre, where it was let go)
    const carried = this.scene.drag; this.scene.drag = null; this.drag = null; this.focus = null;
    if (key) { this.landed(key); return this.resolve(this.drops.get(key).moves, id, x, carried); }
    this.blocked(ndc, id);
    this.sound('return', id);
    // A Witch's Kiss let go on the table is being played: it stays picked and its cards stay up until one is tapped. Let go back over the hand, it is put away.
    if (this.gathered && !this.overHand(at)) { this.refresh(); return; }
    this.reset();                                                       // anything else goes back to where it came from (its spring takes it), and the row closes up
  }
  /** Is a carried card at `at` ({ x, z } on the table) back over the hand? */
  overHand(at) { return !!at && at.z > handSpot(1).z - 3; }
  click(ndc, src) {
    if (this.choice) {
      const moves = this.optionAt(ndc);
      if (moves) return this.resolve(moves, this.choice.src);
      if (this.scene.cardsAt(ndc).length) return;                         // a near miss on some other card keeps the question open; only the empty table (or Esc) cancels
      return this.cancel();
    }
    if (this.sel) {
      const key = this.targetAt(ndc, this.sel);
      if (key) { this.landed(key); return this.resolve(this.drops.get(key).moves, this.sel, this.scene.pointAt(ndc)?.x); }
      if (src && src !== this.sel && !this.gathered) return this.select(src);
      if (this.gathered && src !== this.sel && this.scene.cardsAt(ndc).length) return;     // while a Kiss's cards are up, a near miss on another card keeps them up; the empty table, the Kiss itself or Esc puts it away
      return this.cancel();
    }
    if (src) this.select(src);
  }
  select(id) { this.pick(id); this.refresh(); }
  /**
   * `id` is picked up: where it can go is worked out. A Witch's Kiss brings every card it can take up into one row at once (out of both discard piles and both
   * Chains), so the card itself is tapped; putting it down, or picking anything else, sends them back.
   */
  pick(id) {
    const moves = this.sources.get(id), ids = gatherOf(this.ctx.view, moves, this.seat);
    this.sel = id; this.drops = dropsOf(this.ctx.view, moves, this.seat, { open: !!ids }); this.focus = null;
    this.gathered = ids; this.cb.onGather(ids, ids ? id : null);
  }
  /** A drop on a guarded card by something that attacks or hits: it blocks, with a flash. (Front end only: the engine never offers it.) */
  blocked(ndc, id) {
    const moves = this.sources.get(id) ?? [];
    if (!moves.some((m) => m.type === 'attack' || m.type === 'fireball')) return;
    const h = this.scene.cardsAt(ndc, id)[0], c = h && locate(this.ctx.view, h.card.id)?.card;
    if (c && isGuarded(this.ctx.view, c)) this.scene.flash(c.id);
  }

  /** A drop or a pick has left `moves`: make the one move, or ask the next question in place. */
  resolve(moves, src, x, carried = null) {
    const step = nextStep(moves, { askVia: this.slim });
    if (step.kind === 'commit') { const m = step.move; this.auto = null; this.reset(); this.placed(m, src, x); this.cb.onMove(m, carried); return; }      // `carried`: where a dragged card was let go (it waits there if the last move is still playing)
    this.choice = { step, src }; this.sel = src; this.drops = null; this.focus = null;
    if (step.kind === 'via') this.buttons = { attack: step.attack, shadow: step.shadow };      // only the two attacks while it is asked (Esc or the empty table puts the card back)
    // Once a Witch's Kiss has its card, the row goes back down, so the cards a taken Guardian can be placed on are not covered.
    this.gathered = null; this.cb.onGather(null);
    this.refresh();
  }

  // ---- what is lit ----------------------------------------------------------------------------------------------------------------------
  refresh() {
    const sc = this.scene, w = new Map(), card = (id, level) => { const b = sc.cardBracket(id, level); if (b) w.set(dropKey.card(id), b); };
    const view = this.ctx?.view;
    if (!view) { sc.picked = null; sc.setBrackets(w); return; }
    // While a Chain resolves, the spell that is up always wears the pulsing corners of something that acts now, whatever it asks for next.
    const head = view.phase === 'chain' && view.turn === this.seat ? view.players[this.seat].chain[0] : null;
    if (head) card(head.id, 'ready');
    if (view.phase === 'bonus' && this.auto) card(this.auto, 'ready');       // a second attack (a Maniac's, or a Knight pair's) is picked up for you, but its attacker wears the same corners as any card that can act
    if (this.choice) {
      const st = this.choice.step, name = nameOf(view, this.choice.src);
      if (st.kind === 'via') {
        card(this.choice.src, 'idle'); card(st.attack.targetId, 'idle');
        this.hintText = `${name}: its own Attack, or the Shadow Step’s?`;
      } else if (st.kind === 'arrange') {
        card(this.choice.src, 'idle');
        for (const id of st.others) card(id, 'idle');
        this.hintText = isWarlockBase(view.settings?.mode) ? `${name}: click it to deploy it as it is, or click one of your deployed spells to swap their places.` : `${name}: click it to wind it as it is, or click one of the wound spells to swap their places.`;
      } else {
        for (const o of st.options) card(o.id, 'idle');
        this.hintText = `${name}: ${st.kind === 'card' ? (st.options[0].moves[0].type === 'shadow' ? 'drag it onto what it attacks.' : 'click the card to take.') : locate(view, st.options[0].moves[0].targetId)?.card.key === 'rally' ? 'click the creature to ready.' : 'click the card it will guard.'}`;
      }
    } else if (this.sel && this.drops) {
      for (const [key, { drop }] of this.drops) {
        const level = this.focus === key ? 'focus' : 'idle';
        if (drop.type === 'card') card(drop.id, level);
        else if (drop.type === 'slot') { const s = this.slotOf(drop); if (s) w.set(key, sc.rectBracket(slotRect(s), level)); }
        else if (drop.type === 'pile') { w.set(key, sc.rectBracket(pileZone(drop.owner === this.seat ? 1 : -1), level)); }
        else w.set(key, sc.rectBracket(fieldZone(1), level));
      }
      this.hintText = this.gathered ? `${nameOf(view, this.sel)}: click the card to take.` : promptFor(view, this.sources.get(this.sel), this.seat);
      const wind = this.focus && this.drops.get(this.focus)?.moves.find((m) => m.type === 'wind' && m.pushes);      // First Light: the slot under the pointer, and the Chain it would leave
      if (wind) this.hintText = landing(view, wind);
    } else {
      // on your turn, whatever can be moved is marked, and the marks pulse gently. A Guardian that can only be moved (its one free move a turn, since 19 Nov 2026)
      // is marked only while something else is on offer too, so once both actions and the instants are done the table goes quiet: the turn is yours to end.
      const onlyMoves = (id) => !this.slim && this.sources.get(id).every((m) => m.type === 'reguard'), more = [...this.sources.keys()].some((id) => !onlyMoves(id));
      for (const id of this.sources.keys()) if (more || !onlyMoves(id)) card(id, 'ready');
      if (this.slim) for (const id of this.ctx.actors) card(id, 'ready');      // and every creature that can act (the Warlock, whose act is the Cast button)
      this.hintText = '';
    }
    sc.picked = this.choice?.src ?? this.sel ?? null;                   // the card picked up stands up above its place until the exchange ends
    if (this.choice && this.focus === 'opt') { /* the pointer is on an option: its bracket is already shown */ }
    sc.setBrackets(w); this.cb.onChange();
  }
}
