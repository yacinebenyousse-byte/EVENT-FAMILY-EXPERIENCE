# Contrat visuel — invitation numerique THE RED CARPET EXPERIENCE

## Statut

Document de conception pour une future invitation. Cette mission ne modifie ni les paiements,
ni les webhooks, ni SMTP, ni la billetterie existante. Aucun lien d'invitation ni envoi reel
n'est active.

## Representation web

- Ouvrir uniquement apres verification d'un acces invite payant confirme.
- Presenter une enveloppe noire luxueuse dans une scene noir/argent/chrome.
- Utiliser le logo EFE authentique existant comme sceau ou tampon argenté.
- Ajouter un ruban de velours rouge et un effet d'ouverture discret.
- Conserver le nom `THE RED CARPET EXPERIENCE` et les dates confirmees sans inventer lieu,
  programme ou horaires.
- Respecter `prefers-reduced-motion` : aucune boucle ni animation bloquante.
- Ne pas afficher publiquement de QR d'entree, nom complet, adresse e-mail ou reference.

## Representation e-mail

- Utiliser une illustration statique de l'enveloppe; ne pas annoncer un email interactif universel.
- Email HTML compatible avec texte alternatif, fallback texte brut et lien securise.
- La version HTML peut reprendre le logo EFE, l'enveloppe noire, le sceau argenté et le ruban
  rouge, mais ne doit pas contenir de QR d'entree visible.
- Le PDF nominatif avec QR signe reste la reference d'entree et reste separe de l'invitation.

## Integration future

- Envoyer uniquement apres confirmation par webhook Stripe authentifie.
- Reutiliser les mecanismes existants de `buildTicketEmail` / `deliverOrder`.
- Conserver l'idempotence, les destinataires autorises et les consentements existants.
- Ajouter l'integration sur une branche distincte apres revue du parcours de paiement.
- Ne pas modifier les fonctions Stripe ou SMTP dans cette mission.

## Assets

- Image definitive : chemin reserve `assets/new-year/organisateur-image.webp` apres livraison
  officielle. Ne pas publier ni inventer l'image avant autorisation.
- Piste audio definitive : chemin reserve `assets/new-year/organisateur-new-year.mp3` apres
  livraison officielle. Ne pas publier ni inventer l'audio avant autorisation.
- Les chemins sont documentaires. Le compteur accepte des chemins reels uniquement via les
  attributs `data-image-src` et `data-audio-src` du panneau `#newYearCountdown`.

## Controle et accessibilite

- Les feux sont courts, optimises pour mobile, absents avec `prefers-reduced-motion`.
- Une arrivee apres minuit affiche `BONNE ANNÉE 2027` sans lancer une boucle infinie.
- Le son reste opt-in : bouton accessible, volume limite, couper/reactiver disponible.
