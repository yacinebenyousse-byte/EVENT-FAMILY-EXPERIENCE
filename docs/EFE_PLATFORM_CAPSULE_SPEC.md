# EFE — Cahier des charges technique et socle multi-événements

**État :** proposition de sprint, 2 décembre 2026. **Sources :** issues #1 (cahier des charges général), #8 (site EFE et capsules temporelles), #9 (Red Carpet LVL3).

## Vision produit

EVENT FAMILY EXPERIENCE est la **maison organisatrice** : prestige, excellence, convivialité. Elle propose environ **4 à 5 événements par an**. Chaque événement dispose d'une vitrine dédiée, de son éventuelle billetterie et, après le rendez-vous, d'une **EFE Time Capsule** pouvant conserver des photos et vidéos autorisées. Le site racine ne doit pas rester la vitrine exclusive de The Red Carpet Experience.

## Routes cibles et ordre d'intégration

| Route | Fonction | État technique constaté |
| --- | --- | --- |
| `/` | Maison EFE : récit, valeurs, événements, contact, newsletter opt-in | Encore page Red Carpet ; **PR #3 en brouillon** |
| `/evenements` | Catalogue à venir/en cours/passés, uniquement événements publiés | À créer |
| `/evenements/:slug` | Vitrine de l'événement et modules optionnels | Route + `event.html` / `event.js` déjà existants dans `main` |
| `/api/events` | Cartes publiques filtrées, pas de données clients | `GET` implémenté dans la branche de mission #11, dépendante de la fondation PR #10 |
| `/api/events/:slug` | Détail public d'un événement publié | Route existante, derrière `EFE_MULTI_EVENT_ENABLED` |
| `/reservation` | Lien direct vers le formulaire de l'événement sélectionné | À intégrer sans casser les parcours existants |
| `/evenements/:slug/capsule` | Archives autorisées et capsules privées | À concevoir et implémenter après la billetterie stable |
| `/admin.html` | Édition/publication des événements, réservations, chambres, QR et notifications | Interface multi-événements existante à auditer et compléter |

**Intégration critique :** la PR #3 améliore la vitrine Red Carpet LVL3. **La préserver comme page d'événement avant de remplacer la racine par le site officiel EFE.** Aucun travail concurrent sur `index.html`, `app.js`, `home-v3.css` ou `demo-server.mjs` avant revue.

## Briques existantes à réutiliser

- Node.js/Express/HTML/CSS/JS/SQLite ; pas de réécriture React/Next.js.
- `lib/event-engine.js` possède déjà `events`, `event_ticket_categories`, `event_reservations`, gestion de nuitées, préférences, notification et fonctions de création/édition/duplication/archivage.
- `server.js` expose déjà `/evenements/:slug` et les APIs checkout par événement, conditionnées par `EFE_MULTI_EVENT_ENABLED`.
- `admin-events.js` dispose d'un espace d'administration par événement.
- Billets PDF nominatifs + QR, contrôle d'entrée, consentement newsletter et Stripe webhook signé déjà développés ; **pas d'activation réelle à ce stade**.

## Livrable de la présente PR — fondation codée

`lib/public-event-catalog.js` expose deux fonctions pures :
- `getParisCalendarDay(now)` calcule le jour civil dans `Europe/Paris`.
- `buildPublicEventCatalog(events, { now })` reçoit les lignes récupérées par le backend (par exemple `listEvents(db)`) et renvoie seulement des cartes publiques : `slug`, `href`, `name`, `summary`, `startDate`, `endDate`, `stage`, `venueLabel`, `posterPath`.

Le module exclut les brouillons/archives, rejette les slugs et chemins d'image dangereux, n'inclut ni adresses personnelles ni commandes, et ne fabrique pas une disponibilité. La mission #11 le branche à une route HTTP ; l'accueil et l'index publics ne consomment pas encore cette API. Les tests couvrent les filtres, la confidentialité, l'ordre chronologique et le basculement de date à minuit en France.

**Intégration de la mission #11 :** `GET /api/events` utilise `listEvents(db)` → `buildPublicEventCatalog`, seulement lorsque le schéma multi-événements et son flag sont activés. La route ne retourne aucun événement `draft` et n'active pas les paiements.

### Contrat `GET /api/events` (site officiel EFE)

- La route est publique et en lecture seule. Elle n'est disponible que si `EFE_MULTI_EVENT_ENABLED=true` **et** si le schéma multi-événements est déjà présent ; elle ne lance aucune migration.
- `200 application/json` renvoie un tableau trié chronologiquement. Un catalogue sans événement publié renvoie `[]`.
- Chaque carte ne contient que `slug`, `href`, `name`, `summary`, `startDate`, `endDate`, `stage`, `venueLabel` et `posterPath`. `stage` vaut `upcoming`, `ongoing` ou `past`, calculé selon le jour civil de `Europe/Paris`.
- Les événements brouillons/archivés sont exclus. Les capacités, disponibilités, prix, adresses non confirmées, identifiants internes, commandes et données personnelles ne font pas partie de cette réponse. Aucune disponibilité n'est suggérée.
- Si le drapeau est désactivé ou si le schéma manque, la route renvoie `503` avec `{ "error": "The public event catalog is unavailable." }`. Toutes les réponses de cette route portent `Cache-Control: no-store`.
- Exemple d'appel navigateur : `fetch('/api/events').then(response => response.json())`. Le futur accueil `/` et l'index `/evenements` peuvent consommer le tableau et lier chaque `href` vers la vitrine dédiée `/evenements/:slug`. Afficher les champs textuels comme du texte (ou avec échappement contextuel), jamais comme du HTML non fiable.

## Time Capsule — contrat d'architecture à approfondir

- Cycle : `sealed` → `draft` → `review` → `published` (par décision explicite de l'équipe) → `unpublished/archived`.
- Deux accès séparés : **extraits publics modérés et autorisés** ; **capsule privée accessible aux invités explicitement autorisés**, sans utiliser le QR d'entrée comme identifiant de galerie.
- Galeries chronologiques par chapitres, photos/vidéos, métadonnées/alt, optimisation mobile, retrait sur demande.
- Tables candidates à étudier avant toute migration : `event_capsules`, `event_media`, `media_access_grants`, `media_rights_requests`. Aucune migration appliquée par cette PR.
- Stockage lourd **hors GitHub/Codespaces/SQLite** ; étudier cloud S3-compatible privé (R2 possible, pas encore choisi), URLs signées courtes, vérification MIME/volume, miniatures, politique de conservation et coût. Aucune inscription ni dépense autorisée.
- Demander des autorisations adaptées pour publication d'images identifiables, distinctes du paiement et de la newsletter.

## Calendrier d'exécution par agent

1. **EFE QA / Architect :** revue PR #3, validation mobile et sauvegarde de la vitrine Red Carpet ; ne pas fusionner automatiquement.
2. **EFE Architect + Billetterie :** route publique `GET /api/events` sécurisée, tests, fondation catalogue.
3. **EFE Design Premium :** nouvelle vraie page d'accueil EFE et catalogue ; page Red Carpet séparée, après intégration séquencée.
4. **EFE Billetterie :** lien `/reservation`, capacité 30 si confirmée, 10 sandbox, restrictions alimentaires et nuits/chambres, parcours paiement/QR testés.
5. **EFE Expérience Invités :** invitation enveloppe noire et sceau argent après webhook confirmé, e-mail HTML statique + scène web, admin et notifications.
6. **EFE Cloud Release + Architect :** étude capsule/cloud/consentements, seulement après stabilisation des fonctions essentielles.
7. **EFE QA Sécurité :** tests de bout en bout, contrôle mobile, données privées, accessibilité et sauvegardes.

## Garde-fous et réception

- Red Carpet : **10985 centimes** par billet, 1–4 participants, capacité cible 30 **non confirmée**, sandbox 10 ; pas d'activation Stripe/SMTP réel, paiement ni publicité des réservations avant validation humaine.
- Lieu, horaires, hébergement, animations et droits photos : **ne jamais inventer**.
- Pas de secrets, réservations, DB, PDF/QR ni médias privés dans Git. Les Codespaces publics doivent héberger le mode **démonstration** uniquement.
- Chaque PR : `npm run check`, `npm test`, `git diff --check`, revue de non-régression, tests mobile, bilan **fait / testé / non testé / bloqué**.
- Les fonctionnalités évoquées sont des **objectifs** ; seules les briques explicitement codées et testées peuvent être annoncées comme réalisées.

## Validation continue du catalogue

Le workflow **Node checks** a été intégré sur `main` via la PR #15. La PR de fondation #10 doit désormais être contrôlée par GitHub Actions (Node 22, `npm ci`, `npm run check`, `npm test`, diff et garde-fou des fichiers privés) avant revue et fusion. La PR #13 doit rester empilée sur cette fondation jusqu'à son intégration et être ensuite reciblée sur `main`. **Workflow Node checks intégré sur main**, mais la réussite d'un ancien test local ne remplace pas un contrôle CI frais sur chaque PR.
