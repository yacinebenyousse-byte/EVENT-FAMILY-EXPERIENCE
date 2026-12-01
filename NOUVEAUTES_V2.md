# EVENT FAMILY EXPERIENCE — Site vitrine + inscriptions + invitations (V2)

## Ce qui a changé

1. L'acheteur s'inscrit directement dans la rubrique **Billetterie** du site vitrine : il saisit son adresse e-mail, le nombre de participants (1 à 4) et leurs noms et prénoms. Il peut saisir l'e-mail de chaque participant ; s'il ne le fait pas, l'e-mail du réservataire lui est associé. Une commande ne devient payée qu'après notification Stripe signée.
2. Les billets nominatifs avec QR codes **uniques** apparaissent sur la page de confirmation après la validation de paiement par le webhook. Le site utilise un cookie HttpOnly temporaire, délivré au navigateur qui lance le paiement, pour éviter de diffuser les QR à toute personne possédant simplement l'identifiant de session Stripe. Si le paiement est confirmé sur un autre navigateur, les billets arrivent par e-mail.
3. Le réservataire reçoit par e-mail le PDF de **tous** les billets, et les participants avec leur propre adresse reçoivent leur(s) billet(s) uniquement. Si plusieurs billets ont la même adresse, ils sont regroupés. Le suivi par destinataire évite les renvois déjà réussis lors d'une relance.
4. Sur la page d'inscription, une **case non cochée** permet au réservataire de demander les annonces des **prochaines soirées** (facultatif, sans impact sur l'achat). Il reçoit un e-mail avec un lien à confirmer ; seuls les e-mails confirmés sont abonnés aux annonces. Une vente seule ne constitue jamais un abonnement.
5. Dans `/admin.html`, l'organisateur peut consulter les nombres d'abonnés, préparer une annonce et envoyer les invitations aux abonnés confirmés par vagues de 15 ; les désabonnements sont respectés. **L'envoi n'est pas automatique à la création d'une soirée : le contenu doit être saisi et validé par l'organisateur.**
6. Une page de désabonnement permet d'arrêter les promotions sans annuler les billets ni les e-mails nécessaires au déroulement de l'événement.

## Mise en marche gratuite — démonstration

1. Extraire le ZIP, ouvrir le dossier `event-family-experience` dans VS Code.
2. Sur Windows 11, avec Node.js 22+ installé, lancer : `node demo-server.mjs`.
3. Ouvrir `http://localhost:3000` ; accéder à **Billetterie**, ajouter 1 à 4 personnes, vérifier les champs e-mail, cocher/décocher la case facultative.
4. La simulation **ne crée pas de commande, ne collecte pas d'e-mails, ne prélève rien et ne génère pas de vrai QR**.

## Pour tester les paiements et les QR

1. Réaliser toutes les étapes « mode test » de `README.md` : `npm install`, clés Stripe **test**, webhook signé Stripe, SMTP test, mot de passe admin, secret QR fort et `.env` privé, `VENUE_CONFIRMED=true` et `LEGAL_READY=true` **uniquement dans un environnement de test isolé**. Ne pas activer de vraies ventes tant que les informations réelles ne sont pas vérifiées.
2. Lancer `npm start` (pas `node demo-server.mjs`). Effectuer un paiement **test** via Stripe Checkout, revenir sur la page `merci.html` dans le même navigateur.
3. Vérifier l'affichage des QR, les PDF e-mails (réservataire et participants à e-mail distinct), l'absence de nouveaux billets sur le rafraîchissement, et l'impossibilité d'ouvrir `/api/checkout-tickets` sans le cookie d'origine.
4. Pour tester les annonces en local, ajouter `NEWSLETTER_ENABLED=true` et `NEWSLETTER_TEST_MODE=true` avec `STRIPE_SECRET_KEY=sk_test_...`, `PUBLIC_URL=http://localhost:3000`, SMTP **de test** et des adresses autorisées. Cela n'autorise pas d'encaissements réels. Remettre les deux options à `false` après test.
5. Après un achat avec case cochée, ouvrir le mail de confirmation et **cliquer sur le bouton de confirmation**. Dans `/admin.html`, s'authentifier, afficher le nombre d'abonnés, préparer une annonce puis lancer chaque vague après validation.

## Passage en ligne

- Le site autonome Node/SQLite ne s'importe pas comme backend dans Wix. **Wix gratuit peut servir à la maquette**, mais pour ce parcours exact il faut héberger le site Node sur un serveur compatible, avec HTTPS et stockage SQLite durable, sauvegardes, supervision et reprises d'échec. Un simple hébergeur HTML statique ne suffit pas.
- Le backend livré reste strictement en mode test et refuse `sk_live_...`. Une ouverture en réel exigera une évolution contrôlée du code et une revue de sécurité, en plus du compte Stripe réel, du webhook live, des documents juridiques finalisés et du SMTP expéditeur SPF/DKIM/DMARC.
- Pour les nouvelles soirées, créer une nouvelle campagne dans l'administration et déclencher l'envoi : le projet ne détecte pas les soirées futures tout seul.
- La tenue de la liste d'abonnés est distincte des e-mails transactionnels. En France, respecter les recommandations de la CNIL : consentement volontaire pour les invitations, pas de case précochée, désabonnement possible et information des personnes. Les anciennes commandes ne sont **pas** inscrites d'office aux annonces commerciales.
- **Avant production :** politique de conservation des données, sauvegardes/restaurations éprouvées, procédures d’annulation et remboursements validées, gestion multi-événement, audit sécurité, tests end-to-end Stripe+SMTP, limites d’envoi et conformité des CGV. La jauge du premier événement est configurable dans l’administration et obligatoire pour activer le checkout.

## Tests inclus

`npm test` : formulaires, signatures de webhooks, idempotence des réservations et paiements, génération PDF, QR/scans, double opt-in concurrent, désabonnement, exclusions des campagnes et protection CSV.

`npm run check` : vérification syntaxique du JavaScript. Sans `npm install`, les composants serveur Stripe/SMTP ne peuvent pas être testés intégralement ; aucune transaction ni e-mail réel n'a été validé dans cet environnement.
