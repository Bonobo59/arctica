// ARCTICA – mode solo : l'Automa (règles p. 28-32 du livret, cartes SOLO V8)
'use strict';
// 10 cartes Action : avance de la pile (1-3), roue du haut ↑ ou du bas ↓, sens (horaire / antihoraire),
// icône qui interdit la Faune quand vous êtes meneur, action bonus
const AUTOMA_CARDS = [
  { n: 2, up: true, cw: true, block: true, bonus: 'repro' },
  { n: 2, up: true, cw: false, block: true, bonus: 'repro' },
  { n: 1, up: true, cw: true, block: false, bonus: null },
  { n: 1, up: false, cw: true, block: false, bonus: null },
  { n: 3, up: false, cw: true, block: false, bonus: 'repro' },
  { n: 2, up: true, cw: true, block: false, bonus: 'colony' },
  { n: 3, up: true, cw: true, block: true, bonus: null },
  { n: 1, up: true, cw: false, block: false, bonus: null },
  { n: 3, up: false, cw: false, block: false, bonus: null },
  { n: 1, up: false, cw: false, block: false, bonus: 'colony' }
];
const AUTOMA_BP = { facile: 0, normale: 1, difficile: 2 };
const AUTOMA_TIE = ['bird', 'fish', 'land', 'inv', 'mar'];
const SPACE_CW = [0, 2, 4, 5, 3, 1]; // espaces d'action dans le sens horaire
const AP = G => G.players.findIndex(P => P.automa);
const isSolo = G => !!(G.opts && G.opts.solo);
const HUMAN = 0;

// ---------- mise en place ----------
function soloSetupPlayers(opts) {
  // le joueur 2 est l'Automa
  return [opts.players[0], { name: 'Automa', color: opts.players[0].color === 1 ? 2 : 1, ai: null, automa: opts.solo }];
}
function soloInit(G) {
  const a = AP(G), A = G.players[a];
  A.automa = G.opts.solo; A.acol = ['GA']; A.agen = false; A.cols = { L: [], S: [] };
  G.players[HUMAN].wheels.A = [null, null, null, null];
  G.adeck = shuffle(G, AUTOMA_CARDS.map((_, i) => i)); G.adisc = []; G.acard = null;
}
async function soloSetup(G) {
  // avant l'animal de départ du joueur : 1re carte Faune pour l'Automa, 1 jeton sur sa roue, 1 jeton sur la banquise
  const a = AP(G), A = G.players[a];
  const id = await automaRevealFauna(G);
  if (id == null) return;
  const g = CARD[id].group;
  if (A.supply[g] > 0) { A.supply[g]--; const sec = automaIceTarget(G); await UI.anim(G, { t: 'fly', p: a, g, from: 'supply:' + g, to: 'ring:' + sec }); G.ring.tokens[sec].push({ p: a, g }); }
  log(G, `L'Automa commence avec <i>${CARD[id].fr}</i>.`);
}

// ---------- roue de l'Automa (roue du haut du plateau du joueur) ----------
async function automaWheelAdd(G, g) {
  const a = AP(G), A = G.players[a], w = G.players[HUMAN].wheels.A;
  if (A.supply[g] <= 0) return false;
  const i = w.findIndex(x => !x);
  A.supply[g]--;
  if (i < 0) { await automaFall(G, { k: 'fauna', g, a: true }, null); return true; } // roue pleine : comme s'il venait de tomber
  await UI.anim(G, { t: 'fly', p: a, g, from: 'supply:' + g, to: `wslot:A:${i}`, toP: HUMAN });
  w[i] = { k: 'fauna', g, a: true };
  return true;
}
// banquise visée par un jeton qui tombe : plus petit numéro dans une région de majorité, libre d'Automa si possible
function automaIceTarget(G) {
  const a = AP(G), R = Math.min(G.round, 4), regs = R === 4 ? REGIONS : G.doubles[R - 1];
  const secs = [0, 1, 2, 3, 4, 5].filter(s => G.ring.ice[s] != null && regs.includes(REGIONS[s >> 1])).sort((x, y) => G.ring.ice[x] - G.ring.ice[y]);
  const free = secs.find(s => !G.ring.tokens[s].some(t => t.p === a));
  if (free != null) return free;
  const withFauna = secs.find(s => G.ring.tokens[s].length);
  return withFauna != null ? withFauna : secs[0] != null ? secs[0] : G.ring.ice.findIndex(x => x != null);
}
async function automaFall(G, tok, fromSlot) {
  const a = AP(G), sec = automaIceTarget(G);
  if (sec < 0) return;
  if (fromSlot != null) await UI.anim(G, { t: 'fly', p: HUMAN, g: tok.g, from: `wslot:A:${fromSlot}`, to: 'ring:' + sec, color: G.players[a].color });
  G.ring.tokens[sec].push({ p: a, g: tok.g });
  log(G, `Un ${GROUP_FR[tok.g]} de l'Automa tombe sur la banquise ${G.ring.ice[sec]}.`);
}

// ---------- cartes de l'Automa ----------
async function automaRevealFauna(G) {
  const a = AP(G), A = G.players[a];
  for (let guard = 0; guard < 40; guard++) {
    if (!G.deck.length) { if (!G.discard.length) return null; G.deck = shuffle(G, G.discard); G.discard = []; }
    const id = G.deck.pop(), g = CARD[id].group;
    if (A.supply[g] <= 0) { G.discard.push(id); log(G, `L'Automa défausse <i>${CARD[id].fr}</i> (plus de jeton ${GROUP_FR[g]}).`); continue; }
    await UI.anim(G, { t: 'acard', p: a, id });
    A.acol.unshift(id);
    log(G, `L'Automa joue <i>${CARD[id].fr}</i>.`);
    await automaWheelAdd(G, g);
    automaCheckFlip(G);
    return id;
  }
  return null;
}
function automaCheckFlip(G) {
  const A = G.players[AP(G)];
  if (A.agen || A.acol.length < 6) return;
  A.agen = true; A.acol.splice(A.acol.indexOf('GA'), 1); A.acol.unshift('GA');
  log(G, 'L\'Automa retourne sa carte Génération !');
}
// activation (habileté ou reproduction) de la carte de devant
async function automaActivate(G, kind) {
  const a = AP(G), A = G.players[a], ref = A.acol[0];
  await UI.anim(G, { t: 'cardback', p: a, col: 'A', idx: 0, kind: kind === 'ability' ? 'ability' : 'rep', g: null });
  A.acol.push(A.acol.shift());
  ST(G, a)[kind === 'ability' ? 'ability' : 'repro']++;
  if (ref === 'GA') {
    gainBP(G, a, A.agen ? 4 : 2, 'Génération de l\'Automa', kind === 'ability' ? 'ability' : 'other');
    const next = A.acol.find(x => x !== 'GA');
    if (next != null) { log(G, `L'Automa reproduit <i>${CARD[next].fr}</i>.`); await automaWheelAdd(G, CARD[next].group); }
    return;
  }
  if (kind === 'ability') { const n = AUTOMA_BP[A.automa] ?? 1; log(G, `L'Automa active <i>${CARD[ref].fr}</i>.`); if (n) gainBP(G, a, n, 'habileté de l\'Automa', 'ability'); }
  else { log(G, `L'Automa reproduit <i>${CARD[ref].fr}</i>.`); await automaWheelAdd(G, CARD[ref].group); }
}

// ---------- colonie de l'Automa ----------
const leftKey = (sp) => { const t = REGION_ANGLE[sp.region] * Math.PI / 180; return sp.bx * Math.cos(t) + sp.by * Math.sin(t); };
function automaColonyGroup(G) {
  const a = AP(G), cnt = {};
  for (const arr of G.ring.tokens) for (const t of arr) if (t.p === a) cnt[t.g] = (cnt[t.g] || 0) + 1;
  let best = null; for (const g of AUTOMA_TIE) if (cnt[g] && (!best || cnt[g] > cnt[best])) best = g;
  return best;
}
function automaSpaceFor(G, M, region, g) {
  for (const sub of [1, 2, 3]) {
    const l = Object.values(M.spaces).filter(s => s.region === region && s.sub === sub && s.g.includes(g) && spaceFree(G, s)).sort((x, y) => leftKey(x) - leftKey(y));
    if (l.length) return l[0];
  }
  return null;
}
function automaCanColony(G) {
  const g = automaColonyGroup(G); if (!g) return false;
  const a = AP(G), M = buildMap(G);
  return G.ring.tokens.some((arr, sec) => arr.some(t => t.p === a && t.g === g) && automaSpaceFor(G, M, REGIONS[sec >> 1], g));
}
async function automaColony(G, onlySec) {
  const a = AP(G); const g = onlySec == null ? automaColonyGroup(G) : null;
  let placed = 0;
  for (let sec = 0; sec < 6; sec++) {
    if (onlySec != null && sec !== onlySec) continue;
    const arr = G.ring.tokens[sec];
    for (let i = arr.length - 1; i >= 0; i--) {
      const t = arr[i]; if (t.p !== a || (g && t.g !== g)) continue;
      const M = buildMap(G), sp = automaSpaceFor(G, M, REGIONS[sec >> 1], t.g); if (!sp) continue;
      await UI.anim(G, { t: 'fly', p: a, g: t.g, from: `ringtok:${sec}:${i}`, to: 'space:' + sp.id });
      arr.splice(i, 1); (G.map.tokens[sp.id] = G.map.tokens[sp.id] || []).push({ p: a, g: t.g }); placed++;
      log(G, `L'Automa place un ${GROUP_FR[t.g]} en ${REGION_FR[sp.region]} (sous-région ${sp.sub}).`);
      // connexions : l'Automa ne gagne que des PB ; le joueur relié gagne le bonus normal
      for (const L of M.adj[sp.id]) {
        const other = L.a === sp.id ? L.b : L.a, ot = G.map.tokens[other]; if (!ot || !ot.length || M.spaces[other].shared) continue;
        const q = ot[0].p;
        gainBP(G, a, 1, 'connexion à 2 joueurs', 'colony');
        const bp = bonusToEffects(L.bonus).filter(e => e.t === 'bp').reduce((s, e) => s + e.n, 0); if (bp) gainBP(G, a, bp, 'connexion', 'colony');
        if (q !== a) await runEffects(G, q, bonusToEffects(L.bonus), { src: 'colony' });
      }
    }
  }
  if (onlySec == null) ST(G, a).colony++;
  return placed;
}

// ---------- tour de l'Automa ----------
function automaChoose(G, humanLeads) {
  const blockFauna = humanLeads && G.acard != null && AUTOMA_CARDS[G.acard].block;
  for (const act of ['fauna', 'colony', 'repro', 'ability']) {
    if (!G.avail.includes(act)) continue;
    if (act === 'fauna' && blockFauna) continue;
    if (act === 'colony' && !automaCanColony(G)) continue;
    return act;
  }
  return 'ability';
}
async function automaDo(G, act) {
  const a = AP(G);
  log(G, `L'Automa fait <b>${ACTION_FR[act]}</b>.`);
  if (act === 'fauna') { await automaRevealFauna(G); ST(G, a).fauna++; }
  else if (act === 'colony') await automaColony(G);
  else await automaActivate(G, act === 'repro' ? 'repro' : 'ability');
  automaCheckFlip(G);
}
async function automaLeaderStep(G) {
  // révèle une carte Action, déplace la pile, tourne une roue
  if (!G.adeck.length) { G.adeck = shuffle(G, G.adisc); G.adisc = []; }
  if (G.acard != null) G.adisc.push(G.acard);
  G.acard = G.adeck.shift();
  const c = AUTOMA_CARDS[G.acard];
  await UI.anim(G, { t: 'aaction', id: G.acard });
  let pos = G.markers.stackPos != null ? G.markers.stackPos : 2, idx = SPACE_CW.indexOf(pos), moved = 0;
  const occupied = s => G.markers.placed.includes(s) || s === G.markers.stackPos;
  for (let guard = 0; moved < c.n && guard < 12; guard++) { idx = (idx + 1) % 6; if (!occupied(SPACE_CW[idx])) moved++; }
  const sp = SPACE_CW[idx];
  if (G.markers.stackPos != null) G.markers.placed.push(G.markers.stackPos);
  G.markers.stackPos = sp;
  const ws = ACTION_SPACES[sp].w.map(x => x[0]).sort((x, y) => x - y), w = c.up ? ws[0] : ws[1], d = c.cw ? 1 : -1;
  G.wheelsRot[w] = (G.wheelsRot[w] + d + 4) % 4;
  G.avail = availableActions(G, sp);
  log(G, `Automa (meneur) : carte ${c.n} ${c.up ? '↑' : '↓'} ${c.cw ? '↻' : '↺'}${c.bonus ? ' + bonus ' + (c.bonus === 'repro' ? 'Reproduction' : 'Colonie') : ''} → ${ACTION_FR[G.avail[0]]} + ${ACTION_FR[G.avail[1]]}.`);
  await UI.anim(G, { t: 'pause', ms: 700 });
}
async function automaActStep(G, humanLeads) {
  const act = automaChoose(G, humanLeads);
  await automaDo(G, act);
  if (!humanLeads && G.acard != null) {
    const b = AUTOMA_CARDS[G.acard].bonus;
    if (b === 'repro') { log(G, 'Bonus de l\'Automa : Reproduction.'); await automaActivate(G, 'repro'); }
    if (b === 'colony' && automaCanColony(G)) { log(G, 'Bonus de l\'Automa : Colonie.'); await automaColony(G); }
    automaCheckFlip(G);
  }
}

// ---------- fin de manche ----------
async function automaMelt(G, sec) {
  const a = AP(G);
  if (!G.ring.tokens[sec].some(t => t.p === a)) return;
  log(G, 'L\'Automa colonise depuis la banquise qui fond.');
  await automaColony(G, sec);
}
// événement : un seul jeton sauvé par événement (le plus à gauche), remis sur la roue de l'Automa
function automaRescuePick(G, M, toks) {
  if (!toks.length) return null;
  return toks.slice().sort((x, y) => leftKey(M.spaces[x.sid]) - leftKey(M.spaces[y.sid]))[0];
}
function automaFinal(G, p) {
  const A = G.players[p];
  let ring = 0; for (const arr of G.ring.tokens) for (const t of arr) if (t.p === p) ring++;
  const wheel = (G.players[HUMAN].wheels.A || []).filter(Boolean).length;
  const vp = A.acol.filter(x => typeof x === 'number').reduce((s, id) => s + CARD[id].vp, 0);
  return { rel: ring + wheel, wheels: 0, cards: vp, nCards: A.acol.filter(x => typeof x === 'number').length };
}
