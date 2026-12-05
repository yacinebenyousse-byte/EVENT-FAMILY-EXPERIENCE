# EVENT FAMILY EXPERIENCE — Revue d'intégration de la plateforme visuelle

## État de la livraison
Cette branche / **PR #16**, dépendante de **PR #3**, fournit une première expérience de navigation unifiée. Elle est destinée à la **revue et prévisualisation**, pas à l'ouverture des ventes.

### Routes préparées
| URL | Fonction | Fichier |
| --- | --- | --- |
| `/` | Maison EVENT FAMILY EXPERIENCE : valeurs, univers, prochains événements et Time Capsule annoncée comme future | `efe-home.html` |
| `/maison-efe` | Redirection temporaire de l'ancien chemin de prévisualisation vers `/` | `server.js` |
| `/evenements` | Catalogue d'événements publiés, états vides et erreurs API | `efe-events.html` + `efe-site.js` |
| `/evenements/the-red-carpet-experience` | Vitrine Red Carpet LVL3 intégrale : double ruban rouge, minuterie Paris, formulaire historique | `red-carpet.html` |
| `/evenements/:slug` | Vitrine générique des autres événements | `event.html` / `event.js` |
| `/api/events` | Catalogue réel publié seulement, lié au moteur SQLite multi-événements sous contrôle du flag | `server.js` / `lib/public-event-catalog.js` |
| `/index.html` | Copie conservée de l'ancienne vitrine Red Carpet pour compatibilité | `index.html` |

### Prévisualisation uniquement, sans données réelles
```bash
npm ci
npm run preview:efe
```
Ouvrir **le port 3001** dans Codespaces. Accueil `/`, catalogue `/evenements`, puis fiche `/evenements/the-red-carpet-experience`.

**Important :** `efe-demo-server.mjs` renvoie une **carte explicitement simulée** pour Red Carpet, tirée seulement des dates/titre publics du cahier des charges, sans interroger SQLite. L'interface affiche un bandeau de démonstration. La route `/api/config` retourne `paymentsEnabled:false`; les autres routes API privées et `/api/checkout` sont indisponibles (503). L'administration et les fichiers serveur restent indisponibles. **Ne pas confondre ce port avec `npm start`** : ne jamais rendre ce dernier public avec données ou secrets.

### Liste de réception avant fusion
- [ ] **PR #3** : test GitHub Actions PASS, revue visuelle desktop 1440px / mobile 390px du ruban velours gauche/droit, de l'horloge Paris et du formulaire `#bookingForm`. La photo et l'audio Nouvel An restent à fournir.
- [ ] **PR #16** : tests Node check, suite npm, CI GitHub PASS, navigation intégrale de `/` à `/evenements` à `/evenements/the-red-carpet-experience` puis retour à `/`.
- [ ] Tester sur Chrome/Firefox mobile, clavier, focus, menu, contrastes et `prefers-reduced-motion`. Vérifier liens vers les pages légales et les informations exactes de l'événement.
- [ ] Vérifier que le catalogue réel n'affiche aucun `draft`, `archived` ni information client ; **la carte simulée n'existe que dans la prévisualisation dédiée**.
- [ ] Vérifier les dates, prix serveur **109,85 €**/personne, 1–4 billets, statut de capacité, annulation et refus de vente quand non autorisée.
- [ ] Confirmer l'adresse officielle de contact, les mentions légales et l'organisateur avant de publier.
- [ ] Confirmer lieu et capacité officielle **avant** d'autoriser les paiements ; sandbox toujours 10 places.
- [ ] Prévoir ouverture EFE et Red Carpet via un hébergement HTTPS durable ; Codespaces n'est pas le site de production.

### Séquencement Git
1. Garder PR #16 **empilée** sur PR #3 (base `feat/homepage-premium-v3`) pour isoler les modifications.
2. Après revue humaine + CI, intégrer PR #3 sur `main` ; **pas de fusion automatique**.
3. Recibler PR #16 vers `main`, relancer CI, contrôle visuel, intégration après accord.
4. Parcours sensible Stripe/QR/e-mails/admin et DB : **inchangés par cette PR**. Aucun envoi réel, secret, migration ni paiement ne doit être activé sans instruction explicite.

### Restant après ce sprint
- Version officielle et validée du contenu éditorial (contact, biographies et programmes réels).
- Réservation par événement, confirmation, capacité 30 si validée, invitations enveloppe EFE, hébergements, allergies et contrôle QR mobile de bout en bout.
- Capsules média : stockage cloud privé, droits image, publication par l'équipe et conservation.
- Domaine, hébergement, RGPD/CGV, tests complets et go/no-go d'ouverture.

## Calendrier 2027 — exemples de démonstration

Le port `3001` présente **cinq fiches visuelles**, réparties entre le passage à l'année 2027, le printemps, l'été et l'automne/hiver. Elles **ne sont pas des annonces commerciales**, ne correspondent à **aucune réservation réelle** et ne sont **jamais enregistrées dans la base**.

| Fenêtre de présentation | Concept affiché | Statut |
| --- | --- | --- |
| 31 décembre 2026 – 2 janvier 2027 | **THE RED CARPET EXPERIENCE** | Projet historique de l'organisateur, dates/lieu/conditions à confirmer ; vitrine LVL3 conservée |
| 20 mars 2027 | **MIDNIGHT MASQUERADE** | Concept fictif de bal masqué |
| 26 juin 2027 | **ÉCLAT D’ÉTÉ** | Concept fictif de soirée estivale blanc & argent |
| 18 septembre 2027 | **LES JARDINS SECRETS** | Concept fictif immersif |
| 27 novembre 2027 | **SILVER GALA** | Concept fictif de gala |

Le **serveur de prévisualisation uniquement** importe `lib/efe-demo-events.js` pour alimenter `GET /api/events` avec des cartes **simulées** et `GET /api/demo/events/:slug` avec des détails fictifs. L'interface ajoute un bandeau de démonstration et la mention « prévisualisation » sur les cartes. Les quatre nouveaux concepts disposent d'une page de détail sans paiement : `efe-sample-event.html` / `efe-sample-event.js`. Red Carpet renvoie vers sa vraie vitrine LVL3, toujours avec paiement désactivé sur le port 3001.

Le backend réel `server.js` **n'importe jamais** ces événements fictifs : le véritable `GET /api/events` ne publie que les lignes SQLite `published` autorisées par le flag. Ne jamais copier les fixtures de démonstration dans la base, ni présenter leurs dates, prestations ou lieux comme confirmés. Pour retirer tous les exemples, arrêter le serveur de démo : ils n'existent pas dans l'administration réelle.
