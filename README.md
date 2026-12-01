# EVENT FAMILY EXPERIENCE — THE RED CARPET EXPERIENCE (V2)

**Nouveautés demandées :** inscription complète sur le site, e-mail associé à chaque participant, QR codes affichés sur le site **seulement après paiement confirmé**, envoi de PDF à chaque destinataire, base séparée des abonnés ayant choisi de recevoir les prochaines soirées, double confirmation par e-mail, désabonnement et campagnes administrables. Voir `NOUVEAUTES_V2.md` pour les instructions détaillées.

**Prototype de site vitrine + billetterie à 109,85 € par personne, 1 à 4 participants, billet valable les 3 jours (31 décembre 2026 – 2 janvier 2027).**

Le projet a été construit à partir du document fourni par l'organisateur. Il ne dépend pas de Wix et n'écrase pas un éventuel site Wix existant. Le fichier ZIP original partagé par lien ChatGPT n'était pas directement accessible : ce dossier est une **nouvelle réalisation**, pas une modification de son code.

## 1. Le plus simple : voir le site gratuitement

Installez **Node.js 22 ou supérieur** (Windows 11 et Node 26 conviennent).

1. Décompressez le ZIP de livraison.
2. Ouvrez le dossier `event-family-experience` dans VS Code.
3. Ouvrez le terminal de VS Code, tapez :

   ```powershell
   node demo-server.mjs
   ```

4. Ouvrez **http://localhost:3000** dans votre navigateur.
5. Testez « Billetterie » : les champs, 1 à 4 participants, le prix et la validation fonctionnent. Le bouton présente **un aperçu uniquement** ; il ne prélève rien et n'émet pas de billet.

**Cette prévisualisation ne nécessite ni Wix payant, ni domaine, ni compte Stripe, ni `npm install`.** Pour arrêter : `Ctrl+C` dans le terminal.

## 2. Fonctionnalités fournies

- Design responsive noir / or / rouge, identité « Hollywood Luxury ».
- Site vitrine : accueil, présentation, informations, galeries conceptuelles, FAQ, footer.
- Formulaire nominatif pour 1 à 4 personnes, tarif **calculé côté serveur** à 109,85 € par personne.
- Intégration de **Stripe Checkout** (paiement hébergé chez Stripe) qui reste désactivée tant que l'organisateur n'est pas prêt.
- Webhook signé Stripe : la réservation n'est payée qu'après vérification serveur de la transaction.
- Génération de **PDF nominatifs avec un QR code unique par participant**, envoyés ensemble à l'adresse e-mail du réservataire par SMTP.
- Base SQLite persistante, clé d’idempotence par tentative de réservation et création des billets atomique après confirmation webhook ; les webhooks répétés ne dupliquent pas les billets.
- Administration protégée par Basic Auth avec recherche des réservations récentes, indicateurs de ventes, jauge configurable, demande de remboursement Stripe test et export CSV privé ; l’export neutralise les cellules CSV interprétables comme formules.
- Contrôle d'entrée : `admin.html` avec identifiants, scanner caméra compatible ou saisie manuelle du QR. Une validation par billet **par jour**, sur les trois dates officielles.
- Page de confirmation du paiement, pages de conditions / mentions légales / confidentialité à finaliser.

- Marketing des prochaines soirées : choix du réservataire **facultatif**, e-mail de double confirmation obligatoire, accès aux seuls abonnés confirmés pour les campagnes, lien de désabonnement. Les e-mails des participants non-réservataires ne rejoignent jamais la liste commerciale automatiquement.

## 3. Essai local Stripe Checkout (sandbox isolé)

Le test local est séparé des ventes : il exige NODE_ENV=development, LOCAL_STRIPE_TEST_MODE=true, LOCAL_TEST_CAPACITY=10, une URL localhost, une clé sk_test_, un webhook signé, un secret de billet, un mot de passe admin et un SMTP de bac à sable reconnu. Il ignore uniquement les validations du lieu, des mentions légales et l'interrupteur des ventes ; il ne peut pas être activé en production. Le serveur se lie à 127.0.0.1, l'API refuse les connexions non locales, et les données sont stockées dans data/billetterie-test.sqlite avec 10 places. Le mode marketing et les campagnes sont désactivés.

1. Dans .env, laissez ENABLE_PAYMENTS=false, VENUE_CONFIRMED=false, LEGAL_READY=false et EVENT_CAPACITY= vide. Définissez NODE_ENV=development, PORT=3000, TRUST_PROXY=false, PUBLIC_URL=http://localhost:3000, LOCAL_STRIPE_TEST_MODE=true et LOCAL_TEST_CAPACITY=10. Laissez DB_PATH vide pour que la base de test dédiée soit utilisée automatiquement.
2. Depuis votre compte Stripe, configurez dans .env une clé de test sk_test_.... Utilisez Stripe CLI pour transférer les événements signés vers http://localhost:3000/api/stripe-webhook ; copiez son secret whsec_... temporaire directement dans STRIPE_WEBHOOK_SECRET. Ne partagez ni clé ni secret et vérifiez dans le tableau de bord Stripe que tout secret précédemment exposé a été révoqué/renouvelé avant d'ouvrir Checkout.
3. Configurez un compte SMTP de bac à sable sandbox.smtp.mailtrap.io (Mailtrap Sandbox only), puis définissez SMTP_TEST_MODE=true et SMTP_TEST_RECIPIENT comme adresse de réception d'essai. Les PDF de tous les participants seront redirigés vers cette seule adresse. Aucun autre serveur SMTP n'est autorisé dans ce mode.
4. Générez localement un TICKET_SECRET d'au moins 32 caractères et un ADMIN_PASSWORD unique d'au moins 16 caractères. Renseignez aussi ADMIN_USER. Ne les transmettez pas dans la conversation.
5. Lancez npm start, ouvrez http://localhost:3000 et vérifiez /api/config : paymentsEnabled doit être true, la capacité 10 et le tarif unitaire 10985 centimes. Complétez un Checkout Stripe en mode test et laissez Stripe CLI transmettre son webhook signé. La commande, les billets et les QR ne sont créés/confirmés qu'après vérification du paiement et du montant ; l'état antérieur à cette étape ne crée aucun billet.
6. Contrôlez le PDF reçu dans la boîte SMTP de test, les identités, les QR distincts et le scan dans /admin.html. Un redémarrage conserve uniquement la base de test dédiée. Aucun e-mail commercial n'est envoyé ; les campagnes restent bloquées dans ce mode.

La configuration réelle (ENABLE_PAYMENTS, lieu, obligations légales, capacité officielle, domaine HTTPS, SMTP transactionnel, procédures de remboursement et de sauvegarde) est indépendante. Ce sandbox ne l'active pas et ne constitue pas une validation de production.

### Passage en production

- **Contrat, organisateur, lieu et programmation** : identité de l'organisateur, SIRET si applicable, conditions générales de vente validées, modalités d'annulation / report / remboursement, politique de confidentialité conforme, adresse de contact réelle, assurance et règles locales éventuelles.
- **Infrastructure** : hébergement Node.js 22+ avec **disque persistant et sauvegardes régulières** pour `data/billetterie.sqlite`, HTTPS, domaine, surveillance du serveur et des webhooks, procédure de restauration et de relance d'e-mails non envoyés. *Évitez un hébergement gratuit à stockage éphémère pour une billetterie payante*.
- **Stripe** : le backend livré accepté exclusivement les clés `sk_test_...` et refuse les clés `sk_live_...`. Une ouverture en réel nécessitera une modification explicite du code et une nouvelle revue de sécurité avant déploiement. Ces variables ne permettent pas à elles seules un encaissement en direct.
- **SMTP** : envoi réel de mails vérifié, domaine expéditeur autorisé SPF/DKIM/DMARC.
- **Sécurité** : HTTPS obligatoire, stockage sûr des secrets, `TICKET_SECRET` sauvegardé, mot de passe administrateur robuste. Envisager un vrai contrôle d'accès staff plus élaboré avant un grand événement (utilisateurs distincts et journal d'audit).
- **RGPD** : durée de conservation et suppression des commandes, contrat de sous-traitance, base légale, accès et suppression sur demande.
- **Évolutions recommandées** : gestion multi-événement, procédure d’annulation juridique, sauvegarde automatisée et tests end-to-end avec les comptes du vendeur restent à finaliser. La jauge du premier événement est configurable dans l’administration ; elle est obligatoire avant tout paiement.

**Vérifier systématiquement les ventes, paiements, reçus, PDF et scans en environnement de test avant de passer en réel.**

### Contrôle des billets

- Page : `/admin.html`.
- Login admin configuré dans `.env`.
- Un billet `EFE:v1:...` n'est admis qu'une seule fois sur une journée, et peut être contrôlé les trois journées. Un QR falsifié ne passe pas la validation HMAC.
- Pour simulér une journée avant décembre 2026, définir `CHECKIN_TEST_MODE=true` **uniquement en développement**, puis repasser à `false` avant la production.
- En cas d'e-mail non envoyé, `/api/admin/orders` affiche l'état des commandes et `/api/admin/resend/:id` permet à un administrateur de relancer une émission en échec. Cela nécessite un client HTTP compatible avec l'authentification Basic.

### Ce que ce prototype ne fait pas

- Aucun encaissement en prévisualisation ou avant activation explicite et configuration complète.
- Pas de vrai lieu, de vrais horaires, de photos de précédents événements ou de conditions de remboursement inventés : ces données n'étaient pas dans la source.
- Pas de mise en ligne ni de connexion au compte Wix/Stripe/SMTP de l'organisateur, et aucun paiement déjà activé.
- Pas de billetterie fiable à fort trafic sans révision supplémentaire : ce code est un MVP à tester avant production.

## Sauvegarde et restauration SQLite

La base est créée dans `data/billetterie.sqlite` et utilise SQLite en mode WAL. Avant toute ouverture de ventes, configurez des sauvegardes chiffrées et récurrentes sur un stockage séparé. Pour une copie manuelle, arrêtez le serveur proprement, copiez la base vers un emplacement de sauvegarde protégé, puis redémarrez. Testez périodiquement la restauration sur une instance isolée et vérifiez commandes, billets et scans avant de remplacer une base active. Ne placez jamais `.env` ni les secrets Stripe dans le dépôt de code ou une sauvegarde non protégée.

## 4. Si vous voulez rester sur Wix gratuit

Vous pouvez **poursuivre gratuitement la conception visuelle** sur Wix sans connecter de domaine payant. Wix indique toutefois qu'il faut une offre adéquate pour utiliser **les paiements Wix intégrés**. Ce ZIP est un **site autonome** : il n'existe pas de bouton pour importer directement ce backend Node/Stripe dans l'éditeur Wix. Les éléments éditoriaux, la structure et le design peuvent être reproduits sur Wix, ou le site autonome peut être hébergé séparément avec un nom de domaine personnalisé quand vous serez prêt.

## 5. Commandes utiles

```powershell
node demo-server.mjs  # site en démonstration, sans npm install
npm install            # uniquement si vous configurez le backend
npm start              # serveur avec les routes du paiement (désactivées par défaut)
npm test               # tests de réservation, webhook signé, billets, QR et abonnements
npm run check          # vérification syntaxique
npm audit              # vulnérabilités des dépendances
```

## 6. Fichiers du projet

`index.html` (site), `styles.css` (mise en page), `app.js` (billetterie côté navigateur), `server.js` (Stripe et API), `lib/core.js` (tarifs/validation/QR), `lib/storage.js` (SQLite), `lib/tickets.js` (PDF/email), `lib/audience.js` (gestion des abonnés et campagnes), `abonnement.js` (double opt-in et désabonnement), `admin.html` + `admin.js` (contrôle), `.env.example` (configuration), `conditions.html`, `mentions-legales.html`, `confidentialite.html` (mentions à finaliser).


## Notifications organisateur et rapports

Le module d'administration ajoute une file d'attente persistante et idempotente pour les changements d'état confirmés par les webhooks Stripe, les abonnements confirmés et les rapports quotidiens ou hebdomadaires. Les destinataires sont segmentés par role (finance, organisation, marketing) et les données personnelles ou financieres sont limitees au besoin du role. L'administration permet de régler les événements et destinataires, prévisualiser les courriels et rapports, consulter l'historique et relancer certains échecs apres verification. Le lien d'une réservation ouvre son enregistrement dans l'administration.

Le coupe-circuit ORGANIZER_NOTIFICATIONS_ENABLED reste à false par defaut. Pour un essai local, utilisez NODE_ENV=development, LOCAL_STRIPE_TEST_MODE=true, SMTP_TEST_MODE=true, SMTP_HOST=sandbox.smtp.mailtrap.io, SMTP_TEST_RECIPIENT defini comme boîte Mailtrap Sandbox, les identifiants SMTP fournis par Mailtrap et PUBLIC_URL=http://localhost:3000. Le mode local redirige les destinataires vers cette boîte de test. Activez le coupe-circuit et les événements voulus dans l'administration uniquement pendant l'essai. Les tests automatises utilisent un transport simule et n'envoient aucun message. Le statut accepted signifie que le serveur SMTP a accepte le message; il ne confirme pas sa livraison finale.

La base actuelle ne modélise pas l'hebergement, la restauration ni les tâches de collaborateurs. Les rapports signalent explicitement ces domaines indisponibles au lieu d'inventer des chiffres ou des alertes.
# Module multi-événements — état local (Mission 08)

Le moteur `lib/event-engine.js` ajoute une couche indépendante aux tables existantes : événements, catégories, réservations liées, préférences individuelles chiffrées, chambres, inventaires par nuit, attributions, destinataires par rôle et journal d’audit. Les commandes au paiement restent confirmées uniquement par le webhook Stripe signé existant. Les prix et jauges sont contrôlés côté serveur. Les billets PDF et QR peuvent utiliser les dates, le lieu, le nom et le tarif figés au moment de la réservation.

Le schéma **n’est jamais migré au démarrage**. `EFE_MULTI_EVENT_ENABLED` est désactivé par défaut. Les pages et API multi-événements répondent indisponibles tant que le schéma n’existe pas et que le drapeau n’est pas activé. L’événement de référence est « THE RED CARPET EXPERIENCE », dans les Yvelines, du 31 décembre 2026 au 2 janvier 2027; son lieu exact reste à confirmer. La migration d’une copie de test peut préparer un tarif de 109,85 € et une jauge de 10 places de test; ces valeurs ne configurent pas une ouverture de ventes.

## Migration d’une copie uniquement

1. Créer une copie SQLite avec les sauvegardes SQLite en ligne dans un dossier privé hors du projet.
2. Vérifier cette copie avec `PRAGMA integrity_check` et confirmer qu’elle n’est ni le fichier de production ni la base locale de test active.
3. Dans une seule session locale, définir `NODE_ENV=development`, `LOCAL_STRIPE_TEST_MODE=true`, `LOCAL_TEST_CAPACITY=10`, `ENABLE_PAYMENTS=false`, `EFE_MULTI_EVENT_MIGRATION_APPROVED=true` et `EFE_MULTI_EVENT_DB_PATH` vers le chemin absolu de la copie isolée.
4. Exécuter `npm run migrate:events:copy`. Le script refuse les chemins dans le projet, les fichiers manquants, les alias de la base projet, le mode production et les ventes ouvertes; il ne crée pas de fichier de base.
5. Après contrôle du rapport, retirer le drapeau d’approbation. N’activer `EFE_MULTI_EVENT_ENABLED=true` que pour une instance locale test dont la base migrée est déjà validée.

Une migration de la base principale n’est pas autorisée par ce guide. Elle demande une validation distincte après les essais sur copie et une sauvegarde vérifiée.

## Interfaces et limites actuelles

- Page événement dynamique : `/evenements/:slug`.
- Administration multi-événements : `/admin.html#events`, derrière l’authentification Basic existante.
- Le formulaire recueille les demandes de chambre et de repas, mais ne promet pas qu’une chambre, un service repas ou la prise en charge d’une allergie sera fourni.
- Les rôles Finance, Opérations, Hébergement et Restauration filtrent les notifications. L’administration utilise encore un seul compte global; des comptes et autorisations distincts par personne ne sont pas configurés.
- Les e-mails organisateur sont préparés via l’outbox existante. Aucun test SMTP n’est envoyé par le module. L’expédition reste bloquée par les drapeaux et le destinataire de sandbox.
- `ENABLE_PAYMENTS=false` et `VENUE_CONFIRMED=false` doivent rester inchangés pendant les essais. La mise en production nécessite une validation juridique, un lieu confirmé, une capacité réelle et une revue indépendante de sécurité.
