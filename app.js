const db = supabase.createClient(CONFIG.url, CONFIG.anonKey);
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const dh = n => Number(n).toLocaleString('fr-MA', { minimumFractionDigits: 2 }) + ' DH';
const jour = () => new Date().toLocaleDateString('en-CA');
const fr = d => d.split('-').reverse().join('/');
let T = [], E = [], P = [], vue = location.hash.slice(1);

const ok = ({ data, error }) => { if (error) { alert('Erreur : ' + error.message); throw error; } return data; };
async function tout(table) {
  let r = [], x;
  do { x = ok(await db.from(table).select('*').order('id').range(r.length, r.length + 999)); r.push(...x); } while (x.length === 1000);
  return r;
}
async function charger() {
  ok(await db.rpc('generer_echeances'));
  [T, E, P] = await Promise.all(['traites', 'echeances', 'paiements'].map(tout));
  E.sort((a, b) => a.date_echeance.localeCompare(b.date_echeance));
  P.sort((a, b) => b.date_paiement.localeCompare(a.date_paiement));
  afficher();
}

// Boîte de dialogue : champs = [nom, libellé, type, valeur, obligatoire]
function demander(titre, champs = []) {
  $('#dt').textContent = titre;
  $('#champs').innerHTML = champs.map(([n, l, t, v, req]) =>
    `<label>${l}<input name="${n}" type="${t}" value="${esc(v)}" ${t === 'number' ? 'step="0.01" min="0.01"' : ''} ${req ? 'required' : ''}></label>`).join('');
  const d = $('#dlg'); d.returnValue = ''; d.showModal();
  return new Promise(res => d.onclose = () => res(d.returnValue === 'ok'
    ? Object.fromEntries([...new FormData(d.querySelector('form'))].map(([k, v]) => [k, v.trim() || null])) : null));
}

const actif = id => P.find(p => p.echeance_id === id && !p.annule_le);
const traite = id => T.find(t => t.id === id);
function statut(e) {
  if (actif(e.id)) return 'Payée';
  if (e.annulee) return 'Annulée';
  if (e.date_echeance < jour()) return 'En retard';
  return e.date_echeance.slice(0, 7) === jour().slice(0, 7) ? 'À payer' : 'À venir';
}
const ligne = (titre, detail, boutons = '', cls = '') =>
  `<div class="l ${cls}"><div><b>${esc(titre)}</b><small>${esc(detail)}</small></div><div>${boutons}</div></div>`;
const btn = (a, id, texte, s = '') => `<button class="${s}" data-a="${a}" data-id="${id}">${texte}</button>`;
function ligneE(e) {
  const s = statut(e), p = actif(e.id);
  return ligne(traite(e.traite_id).nom, `${fr(e.date_echeance)}, ${dh(e.montant)}, ${s}`,
    p ? btn('annulerP', p.id, 'Annuler le paiement', 's') : e.annulee ? '' : btn('payer', e.id, 'Marquer payée'),
    s === 'En retard' ? 'retard' : '');
}
const ligneP = p => {
  const e = E.find(x => x.id === p.echeance_id);
  return ligne(traite(e.traite_id).nom, `Payé ${dh(p.montant)} le ${fr(p.date_paiement)}, échéance du ${fr(e.date_echeance)}. ${p.observation || ''}${p.annule_le ? ` ANNULÉ : ${p.motif_annulation}` : ''}`,
    p.annule_le ? '' : btn('annulerP', p.id, 'Annuler', 's'), p.annule_le ? 'retard' : '');
};
const liste = (a, f) => a.map(f).join('') || '<p>Rien à afficher pour le moment.</p>';

const TITRES = { accueil: 'Tableau de bord', traites: 'Mes traites', paiements: 'Paiements', stats: 'Statistiques' };
function stats() {
  const payes = P.filter(p => !p.annule_le);
  const bloc = (titre, cle) => {
    const m = {};
    payes.forEach(p => m[cle(p)] = (m[cle(p)] || 0) + Math.round(p.montant * 100));
    const max = Math.max(...Object.values(m));
    return `<h2>${titre}</h2>` + liste(Object.keys(m).sort().reverse(), k =>
      `<div>${esc(k)} : <b>${dh(m[k] / 100)}</b><div class="barre" style="width:${m[k] / max * 100}%"></div></div>`);
  };
  return bloc('Par année', p => p.date_paiement.slice(0, 4))
    + bloc('Par mois', p => p.date_paiement.slice(0, 7))
    + bloc('Par traite', p => traite(E.find(e => e.id === p.echeance_id).traite_id).nom);
}
function afficher() {
  if (!TITRES[vue]) vue = 'accueil';
  $('#titre').textContent = TITRES[vue];
  document.querySelectorAll('[data-v]').forEach(b => b.dataset.v === vue ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  const visibles = E.filter(e => actif(e.id) || !traite(e.traite_id).supprime_le);
  const mois = visibles.filter(e => e.date_echeance.startsWith(jour().slice(0, 7)) && !e.annulee);
  const retard = visibles.filter(e => statut(e) === 'En retard');
  const attente = visibles.filter(e => ['À payer', 'À venir'].includes(statut(e)));
  const payes = P.filter(p => !p.annule_le);
  const somme = a => a.reduce((s, x) => s + Math.round(x.montant * 100), 0) / 100;
  const kpi = (l, v) => `<div>${l}<b>${v}</b></div>`;
  const mesT = T.filter(t => !t.supprime_le);
  $('#vue').innerHTML = vue === 'accueil' ?
    `<div class="kpi">${kpi('Traites enregistrées', mesT.length)}${kpi('Total réellement payé', dh(somme(payes)))}
     ${kpi('Reste à payer ce mois (prévu)', dh(somme(mois.filter(e => !actif(e.id)))))}${kpi('En attente (12 mois)', attente.length)}${kpi('En retard', retard.length)}</div>
     <h2>En retard</h2>${liste(retard, ligneE)}<h2>Échéances du mois</h2>${liste(mois, ligneE)}
     <h2>Prochaines échéances</h2>${liste(attente.slice(0, 8), ligneE)}<h2>Derniers paiements</h2>${liste(payes.slice(0, 5), ligneP)}`
  : vue === 'traites' ?
    `${btn('editer', '', 'Ajouter une traite')}${liste(mesT, t => ligne(t.nom,
      `${t.organisme}, ${dh(t.montant)} le ${t.jour} du mois, ${t.statut}. ${t.description || ''}`,
      btn('editer', t.id, 'Modifier', 's') + ' ' + btn('pause', t.id, t.statut === 'active' ? 'Suspendre' : 'Réactiver', 's') + ' ' + btn('suppr', t.id, 'Supprimer', 's')))}`
  : vue === 'stats' ? stats()
  : `<p>Total payé : <b>${dh(somme(payes))}</b></p>${liste(P, ligneP)}`;
}

const actions = {
  async payer(id) {
    const e = E.find(x => x.id === id);
    const v = await demander('Enregistrer le paiement', [['date_paiement', 'Date réelle', 'date', jour(), 1], ['montant', 'Montant payé (DH)', 'number', e.montant, 1], ['observation', 'Observation', 'text', '']]);
    if (v) ok(await db.from('paiements').insert({ ...v, echeance_id: id }));
  },
  async annulerP(id) {
    const v = await demander('Annuler ce paiement ? Il restera dans l’historique.', [['motif', 'Motif', 'text', '', 1]]);
    if (v) ok(await db.from('paiements').update({ annule_le: new Date().toISOString(), motif_annulation: v.motif }).eq('id', id));
  },
  async editer(id) {
    const t = traite(id) || {};
    const v = await demander(id ? 'Modifier la traite' : 'Nouvelle traite', [
      ['nom', 'Nom', 'text', t.nom, 1], ['organisme', 'Organisme ou bénéficiaire', 'text', t.organisme, 1],
      ['description', 'Description', 'text', t.description], ['montant', 'Montant mensuel (DH)', 'number', t.montant, 1],
      ['premiere_echeance', 'Première échéance', 'date', t.premiere_echeance, 1], ['jour', 'Jour de paiement (1 à 31)', 'number', t.jour, 1],
      ['nombre', 'Nombre d’échéances', 'number', t.nombre], ['date_fin', 'Date de fin', 'date', t.date_fin],
      ['montant_total', 'Montant total de l’engagement', 'number', t.montant_total]]);
    if (!v) return;
    ok(await (id ? db.from('traites').update(v).eq('id', id) : db.from('traites').insert(v)));
  },
  async pause(id) {
    const a = traite(id).statut === 'active';
    ok(await db.from('traites').update(a ? { statut: 'suspendue' } : { statut: 'active', reprise_le: jour() }).eq('id', id));
  },
  async suppr(id) {
    if (await demander('Supprimer cette traite ? Les paiements sont conservés.'))
      ok(await db.from('traites').update({ supprime_le: new Date().toISOString() }).eq('id', id));
  }
};

document.onclick = async ev => {
  const b = ev.target.closest('button'); if (!b) return;
  if (b.dataset.v) location.hash = b.dataset.v;
  if (b.dataset.a) { await actions[b.dataset.a](b.dataset.id); await charger(); }
};
const id = () => ({ email: $('#email').value, password: $('#mdp').value });
$('#auth').onsubmit = async e => { e.preventDefault(); ok(await db.auth.signInWithPassword(id())); };
$('#inscr').onclick = async () => { if ($('#auth').reportValidity()) { ok(await db.auth.signUp(id())); alert('Vérifiez votre e-mail pour confirmer le compte.'); } };
$('#oubli').onclick = async () => { if ($('#email').reportValidity()) { ok(await db.auth.resetPasswordForEmail($('#email').value, { redirectTo: location.href })); alert('E-mail envoyé.'); } };
$('#out').onclick = () => db.auth.signOut();
db.auth.onAuthStateChange((evt, session) => setTimeout(async () => {
  $('#auth').hidden = !!session; $('#nav').hidden = $('#out').hidden = !session;
  if (!session) { $('#vue').innerHTML = ''; return; }
  if (evt === 'PASSWORD_RECOVERY') {
    const v = await demander('Nouveau mot de passe', [['password', 'Mot de passe', 'password', '', 1]]);
    if (v) ok(await db.auth.updateUser(v));
  }
  if (evt !== 'TOKEN_REFRESHED') charger();
}));
window.addEventListener('focus', () => { if (!$('#nav').hidden && !$('#dlg').open) charger(); });
window.onhashchange = () => { vue = location.hash.slice(1); if (!$('#nav').hidden) { afficher(); scrollTo(0, 0); } };
