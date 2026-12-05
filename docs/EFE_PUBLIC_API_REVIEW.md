# EFE — Checklist de revue API publique des événements (#13)

La PR #13 est fondée sur la PR #10 et **cible désormais `main`**, après intégration du sérialiseur et du workflow de contrôles via les PR #10 et #15.

## Exigences vérifiables

- `GET /api/events` doit être en **lecture seule** ; il dépend de `EFE_MULTI_EVENT_ENABLED=true` et du schéma multi-événements existant ; aucune migration ne doit être créée par une visite publique.
- `503` + `Cache-Control: no-store` lorsque le module n'est pas activé ; `200 []` lorsqu'aucun événement n'est publié.
- La réponse inclut **uniquement** les cartes autorisées du sérialiseur `lib/public-event-catalog.js` ; aucun brouillon, archive, secret, participant, contact, prix, adresse non confirmée ni capacité.
- Les états `upcoming / ongoing / past` se calculent en **Europe/Paris** ; l'ordre de la liste reste chronologique.
- Le serveur `npm run preview` reste **une démonstration isolée** : son API publique d'événements est volontairement indisponible jusqu'à création d'un aperçu fictif adapté.
- Ne pas modifier le parcours Stripe/QR/e-mails, le prix Red Carpet (10985 centimes) ni les modèles de données privés.
- Avant intégration, exiger GitHub Actions `Node checks / test` PASS, `npm run check`, `npm test` et la revue humaine ; aucune vente, migration, donnée client ou publication réelle pendant les tests.

## Séquençage

1. PR #15 : CI sur les PR — **intégrée**.
2. PR #10 : sérialiseur et spécification — **intégrée**.
3. PR #13 : API publique — **à contrôler puis intégrer**, sans la confondre avec la future homepage EFE.
4. Issue #12 : accueil officiel EFE et vitrines indépendantes, une fois la PR #3 Red Carpet validée et le travail des branches coordonné.

Ce document est un contrat de revue, pas une preuve d'activation publique ni une commande de fusion.
