# EVENT FAMILY EXPERIENCE — Équipe de développement IA

## Objectif
Développer la V3 sur le **code V2 existant**, avec plusieurs agents Copilot spécialisés. Cette configuration définit leurs rôles : **aucune session n'est démarrée automatiquement**, aucun abonnement Copilot n'est activé, et l'accès dépend du plan GitHub.

## Agents (sélection dans Copilot / GitHub Agent HQ)
| Agent | Mission | Dossier principal / responsabilité |
| --- | --- | --- |
| **EFE Architect** | Lead technique, plan de sprint, contrats entre agents, revue | Docs, arbitrages, intégration |
| **EFE Design Premium** | Accueil noir-argent, animation, responsive, SEO | `index.html`, `styles.css`, `assets/` |
| **EFE Billetterie** | Réservations, capacité, paiement, PDF/QR | `server.js`, `app.js`, `lib/core.js`, `lib/storage.js`, `lib/payments.js` |
| **EFE Expérience Invités** | E-mails, invitation, galerie, QR mobile, administration | `admin*.js`, `admin.html`, `lib/notifications.js`, `lib/audience.js` |
| **EFE QA Sécurité** | Tests de régression, sécurité, conformité | `tests/` et rapports |
| **EFE Cloud Release** | Codespaces, CI, hébergement, sauvegardes | `.devcontainer/`, `.github/workflows/`, docs |

## Workflow professionnel — trois tâches en parallèle au maximum au démarrage
1. L'architecte découpe l'issue #1 en petites issues **non chevauchantes** avec critère de succès mesurable.
2. Affecter d'abord **Design Premium** à l'accueil, **Billetterie** à une fonctionnalité serveur isolée, **Cloud Release** à la prévisualisation et aux checks. Les opérations invités dépendent des contrats API.
3. Chaque agent utilise **sa propre branche et PR** ; pas d'édition simultanée d'un même fichier. Prévoir des branches `feat/efe-home`, `feat/efe-booking`, `chore/efe-preview` par exemple. Ne pas lancer deux modifications concurrentes de `server.js` / `app.js`.
4. Exiger une revue indépendante par **EFE QA Sécurité** ; exécuter `npm run check` et `npm test`, puis des tests manuels mobiles.
5. Intégrer **une PR à la fois**, synchroniser les branches, relancer les tests sur la version combinée, faire approuver par l'organisateur.
6. Maintenir les services réels désactivés tant que Stripe/CGV/lieu/assurances/capacité/hébergement durable ne sont pas explicitement validés.

## Jalons
- **2 décembre 2026** : accueil premium et tests de prévisualisation, objectifs et non livraison garantie.
- **Semaine du 7 décembre** : lien direct /reservation, contact, règles/consentements, capacité 30 si validée.
- **Mi-décembre** : notifications, QR mobile, invitations ; tests d'intégration.
- **Avant le 30 décembre 2026** : fonctionnalités indispensables testées et version publique maîtrisée, si validations réalisées. Les comptes clients, avantages, galerie avancée et boutique peuvent suivre après.

## Contrats de sécurité / vérité
- **Email de notification de l'organisateur : à confirmer**. Les consignes ont mentionné plusieurs adresses ; ne pas envoyer de messages réels automatiquement.
- Ne pas confondre prix du billet (**109,85 €**) et entier en centimes (**10985**).
- Pas de lieu précis ni horaire inventé, ni de faux décompte ou SOLD OUT marketing.
- Le stockage de réservation est dans une base SQLite isolée ; ni SQLite ni `.env` ni PDF nominatifs dans Git.
- Les invitations, photos et pages publiques ne doivent pas dévoiler de données clients.
- Après chaque PR : expliquer **réalisé / testé / non testé / bloqué**.

## Comment activer
1. Fusionner la PR qui ajoute ces profils à `main`.
2. Dans Codespaces, synchroniser la branche `main` puis recharger le chat Copilot si besoin.
3. Dans le sélecteur d'agent de Copilot Chat / GitHub Agents, choisir un profil `EFE ...` et lui donner **une tâche bornée**. L'agent cloud de GitHub (si autorisé par le plan) peut être lancé sur une issue et produire une PR.
4. Vérifier les quotas de requêtes Copilot / de Codespaces pour éviter les frais. Le port de prévisualisation reste privé.

### Première commande à EFE Architect
> Lis l'issue #1 et les tests existants. Propose trois petites issues indépendantes : accueil premium, réservation directe sans changer les paiements, et qualité/accessibilité. Indique les fichiers que chaque agent doit posséder et les critères de validation. N'active pas de service réel.
