// ARCTICA – jeu en ligne : lobby (Firebase Realtime Database, projet de Zheroes, espace « ar/ »)
// Une partie = ar/g/<gid>/meta (places, options, graine) + ar/g/<gid>/mv/<n> (chaque réponse, dans l'ordre).
// Le moteur est déterministe : chaque appareil rejoue la partie à partir de la graine et des réponses.
'use strict';
const FBCONF = { apiKey: "AIzaSyB2MKyQkvOwhnKE0fBkyk6aPWtK4kTN5aY", authDomain: "zheroes-f291e.firebaseapp.com", databaseURL: "https://zheroes-f291e-default-rtdb.europe-west1.firebasedatabase.app", projectId: "zheroes-f291e", storageBucket: "zheroes-f291e.firebasestorage.app", messagingSenderId: "1060538999398", appId: "1:1060538999398:web:75d5c7566621cfde57c3a7" };
const NR = 'ar', FBFAKE = /fbfake/.test(location.hash);
const pad6 = n => String(n).padStart(6, '0');
class QuitSignal extends Error { }

function fbDB() {
  if (typeof firebase === 'undefined') throw new Error('sdk');
  if (!firebase.apps.length) firebase.initializeApp(FBCONF);
  const db = firebase.database(), ready = firebase.auth().signInAnonymously().then(c => c.user.uid);
  return {
    ready,
    set: (p, v) => db.ref(p).set(v).catch(fbErr), update: (p, o) => db.ref(p).update(o).catch(fbErr), remove: p => db.ref(p).remove().catch(fbErr), push: (p, v) => db.ref(p).push(v).catch(fbErr),
    on(p, cb, lim) { let q = db.ref(p); if (lim) q = q.orderByKey().limitToLast(lim); const h = s => cb(s.val()); q.on('value', h, fbErr); return () => q.off('value', h); },
    onDisc(p) { try { db.ref(p).onDisconnect().remove(); } catch (e) { } },
    claim(p, v) { return db.ref(p).transaction(x => x ? undefined : v).then(r => r.committed).catch(e => { fbErr(e); return false; }); },
    get: p => db.ref(p).once('value').then(x => x.val()),
    tx: (p, fn) => db.ref(p).transaction(fn).then(r => r.snapshot.val()).catch(e => { fbErr(e); return null; })
  };
}
function fbErr(e) { console.error('Firebase', e); NET.err = 'Firebase refuse l’accès (' + ((e && (e.code || e.message)) || e) + '). Il faut ajouter le bloc "ar" dans les règles de la base.'; lobbyRender(); }
function fakeDB() { // tests hors ligne : base partagée entre onglets (localStorage)
  const K = 'arfake', uid = 'u' + Math.random().toString(36).slice(2, 9), subs = [], discs = [];
  // tests : une clé localStorage par chemin, pour que deux onglets qui écrivent en même temps ne s'écrasent pas
  const KP = K + '|', keys = () => { const a = []; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith(KP)) a.push(k); } return a; };
  const read = () => { const tr = {}, ks = keys().sort((a, b) => a.length - b.length || (a < b ? -1 : 1)); for (const k of ks) { try { put(tr, k.slice(KP.length), JSON.parse(localStorage.getItem(k))); } catch (e) { } } return tr; };
  const explode = p => { // un ancêtre stocké d'un bloc est éclaté en clés filles jusqu'à p
    const parts = p.split('/');
    for (let i = 1; i < parts.length; i++) {
      const a = parts.slice(0, i).join('/'), raw = localStorage.getItem(KP + a); if (raw == null) continue;
      let o; try { o = JSON.parse(raw); } catch (e) { o = null; }
      if (o && typeof o === 'object') for (const c in o) if (o[c] != null && localStorage.getItem(KP + a + '/' + c) == null) localStorage.setItem(KP + a + '/' + c, JSON.stringify(o[c]));
      localStorage.removeItem(KP + a);
    }
  };
  const setP = (p, v) => { explode(p); const pre = KP + p; if (v != null) localStorage.setItem(pre, JSON.stringify(v)); keys().filter(k => (v == null && k === pre) || k.startsWith(pre + '/')).forEach(k => localStorage.removeItem(k)); };
  const get = (o, p) => p.split('/').reduce((x, k) => x == null ? x : x[k], o);
  const put = (o, p, v) => { const ks = p.split('/'); let x = o; for (let i = 0; i < ks.length - 1; i++) { if (x[ks[i]] == null || typeof x[ks[i]] !== 'object') x[ks[i]] = {}; x = x[ks[i]]; } const l = ks[ks.length - 1]; if (v == null) delete x[l]; else x[l] = JSON.parse(JSON.stringify(v)); };
  const notify = () => { const tr = read(); subs.forEach(s => { let v = get(tr, s.p); if (v && s.lim) { const o = {}; Object.keys(v).sort().slice(-s.lim).forEach(k => o[k] = v[k]); v = o; } const js = JSON.stringify(v == null ? null : v); if (js !== s.last) { s.last = js; setTimeout(() => s.cb(JSON.parse(js)), 0); } }); };
  const write = () => notify();
  addEventListener('storage', e => { if (!e.key || e.key.startsWith(KP)) notify(); });
  addEventListener('beforeunload', () => { discs.forEach(p => setP(p, null)); });
  let n = 0;
  return {
    ready: Promise.resolve(uid),
    set: (p, v) => { setP(p, v); write(); return Promise.resolve(); },
    update: (p, o) => { for (const k in o) setP(p + '/' + k, o[k]); write(); return Promise.resolve(); },
    remove: p => { setP(p, null); write(); return Promise.resolve(); },
    push: (p, v) => { setP(p + '/' + (Date.now().toString(36) + (n++).toString(36).padStart(3, '0') + uid.slice(1, 4)), v); write(); return Promise.resolve(); },
    on(p, cb, lim) { const s = { p, cb, lim, last: undefined }; subs.push(s); notify(); return () => { const i = subs.indexOf(s); if (i >= 0) subs.splice(i, 1); }; },
    onDisc(p) { discs.push(p); },
    claim(p, v) { if (get(read(), p)) return Promise.resolve(false); setP(p, v); write(); return Promise.resolve(true); },
    get: p => Promise.resolve(JSON.parse(JSON.stringify(get(read(), p) ?? null))),
    tx(p, fn) { const tr = read(); const v = fn(JSON.parse(JSON.stringify(get(tr, p) ?? null))); if (v !== undefined) { setP(p, v); write(); } return Promise.resolve(v === undefined ? get(tr, p) : v); }
  };
}

const NET = { on: false, db: null, uid: null, err: '', players: {}, chat: {}, open: {}, mine: {}, unsub: [], mineSubs: {}, view: null, opts: { symb: true, adv: false, six: false } };
let NETG = null; // partie en ligne ouverte
const store = () => FBFAKE ? sessionStorage : localStorage;
function myPid() { try { const st = store(); let p = st.getItem('ar_pid'); if (!p) { p = 'p' + Math.random().toString(36).slice(2, 12); st.setItem('ar_pid', p); } return p; } catch (e) { return 'p-anon'; } }
function myName() { const x = document.getElementById('lName'); const v = x && x.value.trim(); if (v) { try { store().setItem('ar_name', v.slice(0, 18)); } catch (e) { } return v.slice(0, 18); } try { return store().getItem('ar_name') || ''; } catch (e) { return ''; } }
function myGames() { try { return JSON.parse(store().getItem('ar_games') || '[]'); } catch (e) { return []; } }
function setMyGames(a) { try { store().setItem('ar_games', JSON.stringify(a.slice(-30))); } catch (e) { } }
function addMine(g) { const a = myGames().filter(x => x !== g); a.push(g); setMyGames(a); watchMine(); }
function delMine(g) { setMyGames(myGames().filter(x => x !== g)); if (NET.mineSubs[g]) { NET.mineSubs[g](); delete NET.mineSubs[g]; } delete NET.mine[g]; lobbyRender(); }
const GP = g => `${NR}/g/${g}`;
function toast(t) { let el = $('#toast'); if (!el) { el = document.createElement('div'); el.id = 'toast'; document.body.appendChild(el); } el.textContent = t; el.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('on'), 3200); }

// ---------- connexion et lobby ----------
function netStart() {
  showLobby();
  if (NET.on) return;
  try { NET.db = FBFAKE ? fakeDB() : fbDB(); } catch (e) { NET.err = 'Connexion impossible au lobby (bibliothèque Firebase absente).'; lobbyRender(); return; }
  NET.on = true; NET.err = '';
  NET.db.ready.then(uid => {
    NET.uid = uid; presence('lobby');
    NET.unsub.push(NET.db.on(`${NR}/players`, v => { NET.players = v || {}; lobbyRender(); }));
    NET.unsub.push(NET.db.on(`${NR}/chat`, v => { NET.chat = v || {}; lobbyRender(); }, 40));
    NET.unsub.push(NET.db.on(`${NR}/open`, v => { NET.open = v || {}; lobbyRender(); }));
    watchMine(); lobbyRender();
    const m = location.hash.match(/t=([a-z0-9]+)/); if (m) { NET.view = m[1]; peekTable(m[1]); }
  }).catch(e => { NET.err = 'Connexion refusée par Firebase (' + (e && e.code || e) + '). Active la connexion anonyme dans Firebase Authentication.'; lobbyRender(); });
}
function presence(status) { if (!NET.uid) return; const p = `${NR}/players/${NET.uid}`; NET.db.set(p, { name: myName() || 'Joueur', status, ts: Date.now() }); NET.db.onDisc(p); }
function watchMine() {
  if (!NET.db || !NET.uid) return;
  for (const g of myGames()) if (!NET.mineSubs[g]) NET.mineSubs[g] = NET.db.on(GP(g) + '/meta', m => {
    if (!m) { delMine(g); return; }
    const was = NET.mine[g]; NET.mine[g] = m; lobbyRender();
    if (was && was.status === 'open' && m.status === 'play' && NET.view === g && !NETG) openGame(g);
    const wasMine = was && myTurnIn(was);
    if (myTurnIn(m) && !(NETG && NETG.gid === g) && !wasMine) notifyTurn(m);
  });
}
async function peekTable(g) { const m = await NET.db.get(GP(g) + '/meta'); if (!m) return toast('Table introuvable.'); NET.peek = m; lobbyRender(); }
const seatOf = (m, pid = myPid()) => (m.seats || []).indexOf(pid);
const seatName = (m, i) => m.seats[i] === 'ai' ? `IA ${m.levels[i] || 'normale'}` : m.seats[i] ? (m.names[i] || 'Joueur') : 'Place libre';
function notifyTurn(m) {
  toast(`À toi de jouer : partie de ${m.names[0] || 'ARCTICA'}`);
  if (document.hidden) document.title = '✋ À toi — ARCTICA';
  try { if (window.Notification && Notification.permission === 'granted' && document.hidden) new Notification('ARCTICA', { body: 'C’est à toi de jouer.', icon: 'icon-192.png' }); } catch (e) { }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) document.title = 'ARCTICA – mod de test'; });

function newGid() { return Date.now().toString(36).slice(-5) + Math.random().toString(36).slice(2, 6); }
function createTable(nb) {
  if (!myName()) return toast('Choisis d’abord un pseudo.');
  const me = myPid(), gid = newGid(), at = Date.now(), seed = Math.floor(Math.random() * 1e9) + 1, sides = NET.opts.sides || { bear: 'A', lynx: 'A', eagle: 'A' };
  const seats = Array(nb).fill(''), names = Array(nb).fill(''), levels = Array(nb).fill('');
  seats[0] = me; names[0] = myName();
  const meta = { gid, nb, seats, names, levels, host: me, status: 'open', at, upd: at, seed, turn: -1, opts: { sides, symb: NET.opts.symb, advanced: NET.opts.adv, sixth: NET.opts.six, asym: !!NET.opts.asym, simul: true } };
  NET.db.set(GP(gid) + '/meta', meta).then(() => {
    NET.db.set(`${NR}/open/${gid}`, { gid, name: myName(), nb, n: 1, at });
    addMine(gid); NET.view = gid; toast('Table créée. Partage le lien ou attends qu’un joueur la rejoigne.'); lobbyRender();
  });
}
async function joinTable(gid) {
  if (!myName()) return toast('Choisis d’abord un pseudo.');
  const me = myPid(), name = myName();
  const v = await NET.db.tx(GP(gid) + '/meta', m => {
    if (m == null) return m; if (m.status !== 'open' || m.seats.includes(me)) return;
    const i = m.seats.indexOf(''); if (i < 0) return;
    m.seats[i] = me; m.names[i] = name; m.upd = Date.now(); return m;
  });
  if (!v || !v.seats || !v.seats.includes(me)) return toast('Cette table n’est plus disponible.');
  addMine(gid); NET.view = gid; NET.peek = null;
  NET.db.update(`${NR}/open/${gid}`, { n: v.seats.filter(Boolean).length });
  toast('Tu es inscrit. La partie démarre quand l’hôte la lance.'); lobbyRender();
}
async function setSeatAI(gid, i) {
  const lv = ['', 'facile', 'normale', 'difficile'];
  await NET.db.tx(GP(gid) + '/meta', m => {
    if (!m || m.status !== 'open' || m.host !== myPid()) return;
    if (m.seats[i] && m.seats[i] !== 'ai') return;
    const cur = m.seats[i] === 'ai' ? lv.indexOf(m.levels[i] || 'normale') : 0, nx = lv[(cur + 1) % 4];
    m.seats[i] = nx ? 'ai' : ''; m.levels[i] = nx; m.names[i] = nx ? 'IA ' + nx : ''; return m;
  });
}
async function launchTable(gid) {
  const v = await NET.db.tx(GP(gid) + '/meta', m => {
    if (!m || m.status !== 'open' || m.host !== myPid()) return;
    m.seats.forEach((s, i) => { if (!s) { m.seats[i] = 'ai'; m.levels[i] = 'normale'; m.names[i] = 'IA normale'; } });
    m.status = 'play'; m.upd = Date.now(); return m;
  });
  if (!v || v.status !== 'play') return toast('Impossible de lancer cette table.');
  NET.db.remove(`${NR}/open/${gid}`); openGame(gid);
}
async function leaveTable(gid) {
  const m = NET.mine[gid] || await NET.db.get(GP(gid) + '/meta'), me = myPid();
  if (m && m.status === 'open') {
    if (m.host === me) { NET.db.remove(GP(gid)); NET.db.remove(`${NR}/open/${gid}`); }
    else { await NET.db.tx(GP(gid) + '/meta', x => { if (!x || x.status !== 'open') return; const i = x.seats.indexOf(me); if (i < 0) return; x.seats[i] = ''; x.names[i] = ''; return x; }); NET.db.update(`${NR}/open/${gid}`, { n: m.seats.filter(Boolean).length - 1 }); }
  }
  if (NET.view === gid) NET.view = null; delMine(gid);
}
function sendChat(txt) { txt = (txt || '').trim().slice(0, 280); if (!txt || !NET.uid) return; NET.db.push(`${NR}/chat`, { uid: NET.uid, name: myName() || 'Joueur', text: txt, ts: Date.now() }); }
function inviteLink(gid) { return location.href.split('#')[0] + '#t=' + gid; }

// ---------- affichage du lobby ----------
function showLobby() { HOME.show = false; document.body.classList.add('home-on'); $('#home').classList.add('lobby'); lobbyRender(); }
function agoTxt(t) { const d = (Date.now() - (t || 0)) / 60000; return d < 1 ? 'à l’instant' : d < 60 ? `il y a ${Math.round(d)} min` : d < 1440 ? `il y a ${Math.round(d / 60)} h` : `il y a ${Math.round(d / 1440)} j`; }
const myTurnIn = m => m.status === 'play' && (m.turn === seatOf(m) || (Array.isArray(m.waiting) && m.waiting.includes(seatOf(m))));
function gameLine(g, m) {
  const me = seatOf(m), host = m.host === myPid();
  const seatsH = m.seats.map((s, i) => `<span class="lseat ${s ? (s === 'ai' ? 'ai' : 'hum') : 'free'}" style="--pc:${PLAYER_COLORS[i].css}">${esc(seatName(m, i))}${host && m.status === 'open' && (!s || s === 'ai') ? ` <button class="mini" data-lai="${g}:${i}">🤖</button>` : ''}</span>`).join('');
  let st, btn = '';
  if (m.status === 'open') { st = `Table ouverte · ${m.seats.filter(Boolean).length}/${m.nb}`; btn = host ? `<button class="lbtn primary" data-llaunch="${g}">Lancer${m.seats.some(x => !x) ? ' (places libres → IA)' : ''}</button><button class="lbtn" data-lcopy="${g}">🔗 Lien</button><button class="lbtn" data-lleave="${g}">Supprimer</button>` : `<span class="muted">En attente de l’hôte</span><button class="lbtn" data-lleave="${g}">Quitter</button>`; }
  else if (m.status === 'end') { st = 'Partie terminée' + (m.result ? ' · ' + esc(m.result) : ''); btn = `<button class="lbtn" data-lopen="${g}">Revoir</button><button class="lbtn" data-lforget="${g}">Retirer</button>`; }
  else { const t = m.turn, w = Array.isArray(m.waiting) ? m.waiting : []; st = myTurnIn(m) ? '<b class="myturn">✋ À toi de jouer</b>' : w.length ? `Tour simultané · on attend ${w.map(i => esc(seatName(m, i))).join(', ')}` : t >= 0 ? `Au tour de ${esc(seatName(m, t))}` : 'Partie lancée'; btn = `<button class="lbtn primary" data-lopen="${g}">Ouvrir</button>`; }
  const sd = m.opts && m.opts.sides ? REGIONS.map(r => m.opts.sides[r]).join('') : 'AAA', mapTxt = sd === 'AAA' ? 'Carte normale' : 'Carte ' + REGIONS.map(r => REGION_FR[r] + ' ' + m.opts.sides[r]).join(' · ');
  return `<div class="lgame ${myTurnIn(m) ? 'turn' : ''}"><div class="lgh"><span>${st} <small class="muted">· ${mapTxt}${m.opts && m.opts.symb ? ' · Symbiotic' : ''}${m.opts && m.opts.asym ? ' · Gén. asymétriques' : ''}</small></span><small>${agoTxt(m.upd)}</small></div><div class="lseats">${seatsH}</div><div class="lgb">${btn}</div></div>`;
}
function lobbyRender() {
  const el = $('#home'); if (!el || !el.classList.contains('lobby') || NETG) return;
  const keep = document.activeElement && document.activeElement.id; const chatVal = $('#lChat') ? $('#lChat').value : '';
  const mine = Object.entries(NET.mine).sort((a, b) => (b[1].upd || 0) - (a[1].upd || 0));
  const myTurns = mine.filter(([, m]) => myTurnIn(m)).length;
  const open = Object.values(NET.open).filter(t => !NET.mine[t.gid]).sort((a, b) => b.at - a.at);
  const players = Object.values(NET.players).sort((a, b) => a.name.localeCompare(b.name));
  const chat = Object.values(NET.chat).sort((a, b) => a.ts - b.ts);
  const pk = NET.peek && !NET.mine[NET.peek.gid] ? NET.peek : null;
  el.innerHTML = `<div class="lob">
  <div class="lobhead"><img src="img/logo.webp" alt="ARCTICA"><h1>Jouer en ligne</h1><button class="lbtn" id="lBack">← Menu</button></div>
  ${NET.err ? `<p class="warn lerr">${esc(NET.err)}</p>` : ''}
  <div class="lobgrid">
    <div class="lcol">
      <div class="lcard"><h2>Ton pseudo</h2><div class="lrow"><input id="lName" maxlength="18" placeholder="Pseudo" value="${esc(myName())}"><button class="lbtn primary" id="lNameOk">OK</button></div></div>
      ${pk ? `<div class="lcard inv"><h2>Invitation</h2><p>Table de <b>${esc(pk.names[0])}</b> · ${pk.nb} joueurs</p>${pk.status === 'open' ? `<button class="lbtn primary" data-ljoin="${pk.gid}">Rejoindre</button>` : '<p class="muted">Cette table a déjà commencé.</p>'}</div>` : ''}
      <div class="lcard"><h2>Mes parties ${myTurns ? `<span class="pill">${myTurns}</span>` : ''}</h2>${mine.length ? mine.map(([g, m]) => gameLine(g, m)).join('') : '<p class="muted">Aucune partie. Crée une table ou rejoins-en une.</p>'}
      <p class="muted small">Les parties sont enregistrées en ligne : tu peux fermer le jeu et revenir jouer ton tour plus tard (la partie apparaît en haut de « Mes parties » quand c’est à toi). À ton retour, les coups joués pendant ton absence sont rejoués avec leurs animations. Les tours des IA sont joués par l’appareil d’un joueur qui a la partie ouverte.</p></div>
      <div class="lcard"><h2>Créer une table</h2>
        <div class="lrow">${[2, 3, 4].map(n => `<button class="lbtn primary" data-lnew="${n}">${n} joueurs</button>`).join('')}</div>
        ${mapPicker('l', NET.opts.map, NET.opts.pick)}
        <label class="opt2"><input type="checkbox" id="lSymb" ${NET.opts.symb ? 'checked' : ''}> Booster Symbiotic</label>
        <label class="opt2"><input type="checkbox" id="lAdv" ${NET.opts.adv ? 'checked' : ''}> Mise en place avancée</label>
        <label class="opt2"><input type="checkbox" id="lAsym" ${NET.opts.asym ? 'checked' : ''}> Générations asymétriques <small class="muted">(active la mise en place avancée)</small></label>
        <label class="opt2"><input type="checkbox" id="lSix" ${NET.opts.six ? 'checked' : ''}> Variante Sixième sens</label>
        <p class="muted small">L’hôte peut mettre une IA sur chaque place libre (🤖, plusieurs clics pour changer le niveau).</p></div>
      <div class="lcard"><h2>Tables ouvertes</h2>${open.length ? open.map(t => `<div class="lopen"><span><b>${esc(t.name)}</b> · ${t.n}/${t.nb} joueurs · ${agoTxt(t.at)}</span><button class="lbtn primary" data-ljoin="${t.gid}">Rejoindre</button></div>`).join('') : '<p class="muted">Aucune table ouverte pour l’instant.</p>'}</div>
    </div>
    <div class="lcol">
      <div class="lcard"><h2>En ligne <small>${players.length}</small></h2>${players.map(p => `<div class="lpl"><i class="dot ${p.status}"></i>${esc(p.name)} <small>${p.status === 'game' ? 'en partie' : p.status === 'lobby' ? 'au lobby' : esc(p.status || '')}</small></div>`).join('') || '<p class="muted">Connexion…</p>'}</div>
      <div class="lcard chat"><h2>Discussion</h2><div class="lchat" id="lChatLog">${chat.map(c => `<div><b>${esc(c.name)}</b> ${esc(c.text)}</div>`).join('') || '<p class="muted">Pas encore de message.</p>'}</div>
        <div class="lrow"><input id="lChat" maxlength="280" placeholder="Message…" value="${esc(chatVal)}"><button class="lbtn" id="lSend">Envoyer</button></div></div>
    </div>
  </div></div>`;
  const log = $('#lChatLog'); if (log) log.scrollTop = 1e9;
  if (keep && $('#' + keep)) { const k = $('#' + keep); k.focus(); if (k.setSelectionRange) k.setSelectionRange(k.value.length, k.value.length); }
}
document.addEventListener('click', e => {
  if (!$('#home') || !$('#home').classList.contains('lobby')) return;
  const b = e.target.closest('button'); if (!b) return;
  const d = b.dataset;
  if (b.id === 'lBack') { $('#home').classList.remove('lobby'); showHome(true); return; }
  if (b.id === 'lNameOk') { myName(); presence('lobby'); toast('Pseudo enregistré.'); return; }
  if (b.id === 'lSend') { sendChat($('#lChat').value); $('#lChat').value = ''; return; }
  if (d.lnew) { const mp = readMap('l'); NET.opts = { symb: $('#lSymb').checked, adv: $('#lAdv').checked, six: $('#lSix').checked, asym: $('#lAsym').checked, map: mp.mode, pick: mp.pick, sides: mp.sides }; if (NET.opts.asym) NET.opts.adv = true; createTable(+d.lnew); }
  else if (d.ljoin) joinTable(d.ljoin);
  else if (d.lai) { const [g, i] = d.lai.split(':'); setSeatAI(g, +i); }
  else if (d.llaunch) launchTable(d.llaunch);
  else if (d.lleave) leaveTable(d.lleave);
  else if (d.lforget) delMine(d.lforget);
  else if (d.lopen) openGame(d.lopen);
  else if (d.lcopy) { const t = inviteLink(d.lcopy); (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => toast('Lien copié : envoie-le à tes joueurs.')).catch(() => prompt('Lien d’invitation :', t)); }
});
// garder les réglages de « Créer une table » malgré les rafraîchissements du lobby
document.addEventListener('change', e => {
  if (!e.target.closest || !e.target.closest('#home.lobby') || !$('#lMap')) return;
  const mp = readMap('l'); NET.opts = { symb: $('#lSymb').checked, adv: $('#lAdv').checked, six: $('#lSix').checked, asym: $('#lAsym').checked, map: mp.mode, pick: mp.pick };
  if (e.target.id === 'lAsym' && e.target.checked) { $('#lAdv').checked = true; NET.opts.adv = true; }
});
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target && e.target.id === 'lChat') { sendChat(e.target.value); e.target.value = ''; } if (e.key === 'Enter' && e.target && e.target.id === 'lName') { myName(); presence('lobby'); toast('Pseudo enregistré.'); } });

// ---------- partie en ligne ----------
async function openGame(gid) {
  if (NETG && NETG.gid === gid) { $('#home').classList.remove('lobby'); HOME.show = false; document.body.classList.remove('home-on'); fitBoard(); render(); return; }
  if (openGame.busy) return; openGame.busy = true;
  try { await openGame2(gid); } finally { openGame.busy = false; }
}
async function openGame2(gid) {
  const m = await NET.db.get(GP(gid) + '/meta');
  if (!m) { toast('Partie introuvable.'); delMine(gid); return; }
  if (m.status === 'open') { toast('La partie n’a pas encore été lancée.'); return; }
  netQuit(true);
  const mv = (await NET.db.get(GP(gid) + '/mv')) || {};
  const moves = []; Object.keys(mv).sort().forEach(k => { moves[+k] = JSON.parse(mv[k].v); });
  const players = m.seats.map((s, i) => ({ name: m.names[i] || 'Joueur', color: i, ai: s === 'ai' ? (m.levels[i] || 'normale') : null }));
  // tour par tour : les coups déjà vus passent en accéléré, ceux manqués depuis la dernière visite sont rejoués avec leurs animations
  let seen = getSeen(gid); seen = seen == null ? moves.length : Math.min(seen, moves.length);
  const N = NETG = { gid, meta: m, me: myPid(), mySeat: seatOf(m), moves, mi: 0, catchup: seen > 0, seen, replayEnd: moves.length, rp: null, unsub: [] };
  G = newGame({ players, sides: m.opts.sides, advanced: !!m.opts.advanced, sixth: !!m.opts.sixth, symb: !!m.opts.symb, asym: !!m.opts.asym, simul: !!m.opts.simul, seed: m.seed });
  HIST = []; HISTH = []; viewP = Math.max(0, N.mySeat); prevRot = null; prevStack = null; pending = null;
  N.G = G; Object.defineProperty(G, '_net', { value: N, enumerable: false });
  N.unsub.push(NET.db.on(GP(gid) + '/mv', v => netMoves(N, v || {})));
  N.unsub.push(NET.db.on(GP(gid) + '/meta', x => { if (x) N.meta = x; }));
  N.here = {}; N.unsub.push(NET.db.on(GP(gid) + '/here', x => { N.here = x || {}; N.hereOk = true; }));
  const beat = () => { if (NETG === N) NET.db.set(GP(gid) + '/here/' + N.me, Date.now()); };
  if (N.mySeat >= 0) { beat(); const t = setInterval(beat, 8000); N.unsub.push(() => { clearInterval(t); NET.db.remove(GP(gid) + '/here/' + N.me); }); }
  presence('game'); document.body.classList.add('online');
  $('#home').classList.remove('lobby'); HOME.show = false; document.body.classList.remove('home-on');
  if (N.catchup) { $('#prompt').innerHTML = `<div class="q muted">Chargement de la partie (${moves.length} coups)…</div>`; }
  fitBoard(); render();
  netLoop(N);
}
async function netLoop(N) {
  while (NETG === N && !G.over) {
    AI.beginStep(JSON.stringify(G));
    try { await step(G); }
    catch (e) {
      if (e instanceof QuitSignal || NETG !== N) return;
      console.error(e); G.log.push('<span style="color:red">Erreur : ' + esc(e.message) + '</span>'); render(); return;
    }
  }
  if (NETG !== N) return;
  N.catchup = false; render();
  if (N.meta.status !== 'end') {
    const best = [...G.final].sort((a, b) => b.total - a.total)[0];
    NET.db.update(GP(N.gid) + '/meta', { status: 'end', turn: -1, upd: Date.now(), result: `${G.players[best.p].name} gagne avec ${best.total} PB` });
  }
}
function netMoves(N, obj) {
  if (NETG !== N) return;
  for (const k of Object.keys(obj).sort()) { const i = +k; if (N.moves[i] === undefined) N.moves[i] = JSON.parse(obj[k].v); }
  if (pending && pending.net && N.moves[pending.idx] !== undefined) {
    const p = pending, v = N.moves[p.idx]; pending = null; AI.record(v); p.resolve(v);
  }
}
function netAsk(spec) {
  const N = NETG; if (!N || N.G !== G) return Promise.reject(new QuitSignal());
  const idx = N.mi++; (N.trace = N.trace || [])[idx] = (spec.p ?? '') + '|' + spec.title;
  if (N.moves[idx] !== undefined) {
    const v = N.moves[idx]; AI.record(v);
    if (N.catchup && (idx + 1 >= N.seen || N.moves[idx + 1] === undefined)) { N.catchup = false; render(); }
    if (!N.catchup && idx >= N.seen && idx < N.replayEnd) return replayStep(N, idx, spec, v); // coup manqué : on le montre
    if (!N.catchup) setSeen(N, idx + 1);
    return Promise.resolve(v);
  }
  if (N.catchup) N.catchup = false;
  if (N.rp) { N.rp = null; }
  setSeen(N, idx);
  const seat = spec.p, owner = N.meta.seats[seat];
  if (N.meta.turn !== seat && N.meta.status === 'play') { N.meta.turn = seat; NET.db.update(GP(N.gid) + '/meta', { turn: seat, upd: Date.now() }); }
  return new Promise((resolve, reject) => {
    pending = { spec, resolve, reject, net: true, idx, ai: owner === 'ai', wait: owner !== 'ai' && owner !== N.me }; multiSel = [];
    if (seat != null && !(pending.wait && N.mySeat >= 0 && viewP === N.mySeat && false)) viewP = seat;
    render();
    if (!pending.ai && !pending.wait) { if (document.hidden) notifyTurn(N.meta); }
    if (pending.ai) {
      const me = pending, P = G.players[seat];
      const run = async () => {
        if (pending !== me || NETG !== N) return;
        if (!isDriver(N)) { setTimeout(run, 2500); return; } // un seul appareil fait jouer les IA
        const g = cloneG(G); let v; try { v = await aiDecide(g, spec, P.ai || 'normale'); } catch (e) { console.error(e); v = quickPick(g, spec); }
        if (pending === me && NETG === N) netWrite(N, idx, v);
      };
      setTimeout(run, ANIM ? AI_DELAY : 30);
    }
  });
}
// ---------- tour simultané : chacun prépare son tour sur son appareil ----------
function specGame(S, p, order) { const g = cloneG(S); g.phase = 'specact'; g.specP = p; g.specLeader = p === order[0]; return g; }
async function specAI(N, S, p, order) {
  const g = specGame(S, p, order), rec = [], lvl = G.players[p].ai || 'normale', save = [AI.snap, AI.answers];
  AI.beginStep(JSON.stringify(g));
  Object.defineProperty(g, '_sim', { enumerable: false, writable: true, value: async spec => {
    let v; if (spec.p !== p) v = quickPick(g, spec); else { try { v = await aiDecide(cloneG(g), spec, lvl); } catch (e) { v = quickPick(g, spec); } rec.push(v); }
    AI.record(v); return v; } });
  try { await step0(g); } catch (e) { console.error(e); }
  AI.snap = save[0]; AI.answers = save[1];
  return rec;
}
async function specHuman(N, Greal, S, p, order) {
  let replay = [];
  try {
    for (;;) {
      const g = specGame(S, p, order), rec = [], deck0 = g.sim.sub[p].length, six0 = g.players[p].sixth, q = replay.slice();
      let revealAt = null;
      const chk = () => { if (revealAt == null && (g.sim.sub[p].length < deck0 || g.players[p].sixth !== six0)) revealAt = rec.length; };
      Object.defineProperty(g, '_sim', { enumerable: false, writable: true, value: spec => {
        if (spec.p !== p) return Promise.resolve(quickPick(g, spec));
        chk();
        if (SPEC && SPEC.want) { SPEC.want = false; if (SPEC.can()) { replay = rec.slice(0, -1); REPLAYING = true; return Promise.reject(new UndoSignal()); } }
        if (q.length) { const v = q.shift(); rec.push(v); return Promise.resolve(v); }
        REPLAYING = false;
        return new Promise((resolve, reject) => { pending = { spec, resolve: v => { rec.push(v); resolve(v); }, reject, local: true }; multiSel = []; render(); });
      } });
      SPEC = {
        can: () => { chk(); return rec.length > 0 && (revealAt == null || rec.length - 1 >= revealAt); },
        want: false,
        undo: () => { if (!SPEC.can()) return; if (!pending) { SPEC.want = true; return; } replay = rec.slice(0, -1); REPLAYING = true; const pd = pending; pending = null; pd.reject(new UndoSignal()); }
      };
      G = g; render();
      try { await step0(g); } catch (e) { if (e instanceof UndoSignal) continue; throw e; }
      REPLAYING = false; chk();
      if (SPEC.want) { SPEC.want = false; if (SPEC.can()) { replay = rec.slice(0, -1); REPLAYING = true; continue; } }
      let v;
      try { v = await new Promise((resolve, reject) => { pending = { spec: { p, title: 'Tour simultané : validez votre tour', options: [{ v: 'ok', label: '✔ Valider mon tour', primary: true }] }, resolve, reject, local: true }; render(); }); }
      catch (e) { if (e instanceof UndoSignal) continue; throw e; }
      if (v === 'ok') return { rec, g };
    }
  } finally { SPEC = null; REPLAYING = false; }
}
async function netSimulCollect(Gr, order) {
  const N = NETG; if (!N || Gr !== N.G) return null;
  const saveAI = [AI.snap, AI.answers.slice()];
  const path = GP(N.gid) + '/sim/' + Gr.sim.key, S = JSON.stringify(Gr);
  const got = {}, load = x => { for (const k in (x || {})) got[k] = JSON.parse(x[k].v); };
  load(await NET.db.get(path));
  const missing = () => order.filter(p => got[p] === undefined);
  let lastW = null;
  const pubWaiting = () => { const w = missing().filter(p => N.meta.seats[p] && N.meta.seats[p] !== 'ai'), js = JSON.stringify(w); if (js === lastW) return; lastW = js; if (JSON.stringify(N.meta.waiting || []) !== js) NET.db.update(GP(N.gid) + '/meta', { waiting: w, upd: Date.now() }); };
  pubWaiting();
  if (missing().length) {
    // IA : seul l'appareil « pilote » prépare leurs coups
    const ais = order.filter(p => N.meta.seats[p] === 'ai' && got[p] === undefined);
    if (ais.length) {
      const tryAI = async () => { for (const p of ais) if (got[p] === undefined && isDriver(N)) { pending = { spec: { title: 'Tour simultané : l\u2019IA prépare son coup…' }, wait: true }; render(); const rec = await specAI(N, S, p, order); await NET.db.claim(path + '/' + p, { v: JSON.stringify(rec), by: N.me }); } };
      await tryAI();
    }
    let gShow = null;
    for (const p of order) if (N.meta.seats[p] === N.me && got[p] === undefined) {
      if (document.hidden) notifyTurn(N.meta);
      const r = await specHuman(N, Gr, S, p, order); gShow = r.g;
      await NET.db.claim(path + '/' + p, { v: JSON.stringify(r.rec), by: N.me });
    }
    // attente des autres joueurs (on garde sous les yeux le résultat de son propre tour)
    await new Promise(resolve => {
      let un = null, iv = null;
      const check = x => { if (x) load(x); pubWaiting(); const m = missing(); if (!m.length) { if (un) un(); clearInterval(iv); resolve(); return; }
        pending = { spec: { title: 'Tour simultané : en attente de ' + m.map(q => G.players[q] ? G.players[q].name : '?').join(', ') }, wait: true }; render(); };
      un = NET.db.on(path, check);
      let busy = false;
      iv = setInterval(async () => { if (NETG !== N) { clearInterval(iv); if (un) un(); return; } if (busy) return; busy = true; try { const ais2 = order.filter(p => N.meta.seats[p] === 'ai' && got[p] === undefined); for (const p of ais2) if (isDriver(N)) { const rec = await specAI(N, S, p, order); await NET.db.claim(path + '/' + p, { v: JSON.stringify(rec), by: N.me }); } } finally { busy = false; } }, 3000);
      check(null);
    });
    if (gShow) { /* rien */ }
  }
  if (Array.isArray(N.meta.waiting) && N.meta.waiting.length) NET.db.update(GP(N.gid) + '/meta', { waiting: [], upd: Date.now() });
  G = Gr; pending = null; AI.snap = saveAI[0]; AI.answers = saveAI[1]; render();
  return got;
}
function isDriver(N) {
  if (N.mySeat < 0 || !N.hereOk) return false; // on attend de savoir qui est connecté avant de faire jouer les IA
  const now = Date.now(), live = N.meta.seats.filter(s => s && s !== 'ai' && (s === N.me || now - ((N.here || {})[s] || 0) < 20000));
  return live[0] === N.me;
}
function netWrite(N, idx, v) { return NET.db.claim(GP(N.gid) + '/mv/' + pad6(idx), { v: JSON.stringify(v === undefined ? null : v), by: N.me, t: Date.now() }); }
function netAnswer(v) { // réponse de l'humain local
  const N = NETG, p = pending; if (!N || !p || !p.net || p.wait || p.ai) return;
  pending = null; N.moves[p.idx] = v; netWrite(N, p.idx, v); AI.record(v); p.resolve(v);
}
// mémoire locale du dernier coup vu pour chaque partie
function getSeen(gid) { try { const v = store().getItem('ar_seen_' + gid); return v == null ? null : +v; } catch (e) { return null; } }
function setSeen(N, i) { if (i <= (N.lastSeenW || 0)) return; N.lastSeenW = i; try { store().setItem('ar_seen_' + N.gid, String(i)); } catch (e) { } }
// rejouer un coup manqué : bandeau « Coups manqués k / n » + bouton pour passer le rattrapage
async function replayStep(N, idx, spec, v) {
  N.rp = { k: idx - N.seen + 1, n: N.replayEnd - N.seen, p: spec.p };
  if (spec.p != null) viewP = spec.p;
  render();
  await new Promise(r => setTimeout(r, ANIM ? 380 : 0));
  setSeen(N, idx + 1);
  if (idx + 1 >= N.replayEnd) { N.rp = null; render(); }
  return v;
}
function skipReplay() { const N = NETG; if (!N || !N.rp) return; N.catchup = true; N.seen = N.replayEnd; N.rp = null; render(); }
function netQuit(silent) {
  const N = NETG; if (!N) return;
  N.unsub.forEach(f => f()); NETG = null; document.body.classList.remove('online');
  if (pending) { const rj = pending.reject; pending = null; rj(new QuitSignal()); }
  G = null; if (!silent) presence('lobby');
}
