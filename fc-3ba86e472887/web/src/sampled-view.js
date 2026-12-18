/** Determinization of a viewFor projection. No actual hidden identities or RNG enter here.
 * Public transfers are remembered by each seat. A fixed sample supports legacy search's future draws;
 * it is not a belief model. Never pass this hypothetical state to the real engine for resolution. */
export function createSampler(seed = 1) {
  const owners = new Map();
  return (view) => {
    const v = structuredClone(view), seen = new Set();
    for (const p of v.players) for (const z of ['hearts','field','chain','discard','hand']) for (const c of p[z]) if (!c.hidden) { seen.add(c.id); owners.set(c.id,p.idx); }
    const cards = [0,1].flatMap(owner => [
      ...Object.entries(v.settings.deck).flatMap(([key,n]) => Array.from({length:n},(_,i)=>({id:`${owner}-${key}-${i+1}`,key,owner}))),
      ...['warlock','guardian'].map(key=>({id:`${owner}-${key}-s0`,key,owner})),
    ]).map(c=>({...c,owner:owners.get(c.id)??c.owner}));
    let x=(seed*7919+v.turnNumber*104729)>>>0;
    const rnd=()=>((x=(Math.imul(x,1664525)+1013904223)>>>0)/4294967296);
    const pools = v.players.map(p => cards.filter(c => c.owner === p.idx && !seen.has(c.id)));
    const needs = v.players.map(p => [...p.hand, ...p.deck].filter(c => c.hidden).length);
    // Transfers between observations can invalidate remembered ownership. Reconcile those
    // guesses with public zone sizes, using unseen inventory; never invent extra cards.
    for (const pool of pools) for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    const spare = pools.flatMap((pool, i) => pool.splice(needs[i]));
    for (const p of v.players) {
      const pool = pools[p.idx];
      while (pool.length < needs[p.idx]) {
        const c = spare.pop();
        if (!c) throw new Error('Public card inventory cannot fill this position.');
        pool.push({ ...c, owner: p.idx });
      }
      for (const z of ['hand', 'deck']) p[z] = p[z].map(c => c.hidden ? pool.pop() : c);
    }
    return v;
  };
}
