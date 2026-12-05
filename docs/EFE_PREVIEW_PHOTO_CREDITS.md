# EFE — Photographies de démonstration (non générées par IA)

Ces cinq visuels sont **de véritables photographies de photographes**, publiées sur **Unsplash**, et non des images générées par intelligence artificielle. Elles sont utilisées comme **images d'ambiance illustratives** pour la seule prévisualisation EFE, **pas** comme photos d'événements EFE passés ou de lieux réservés.

Leur usage est couvert par la [licence Unsplash](https://unsplash.com/license), consultée le 5 décembre 2026 ; crédit non obligatoire mais donné ici volontairement. La licence de la photographie ne supprime pas d'éventuels droits de tiers (personnes, marques, lieux) ; vérifier ces droits et remplacer les images si nécessaires avant toute campagne publicitaire.

| Concept EFE fictif | Source photographique authentique | Auteur / auteur identifié | Licence |
|---|---|---|---|
| THE RED CARPET EXPERIENCE (illustration de l'entrée seulement) | [Ornate entrance with red carpet and grand staircase](https://unsplash.com/photos/ornate-entrance-with-red-carpet-and-grand-staircase-5G_M5vs7agg) | Alsu Vershinina | Unsplash |
| MIDNIGHT MASQUERADE | [Ornate golden masquerade mask with red feathers](https://unsplash.com/photos/ornate-golden-masquerade-mask-with-red-feathers-jDJMOwTCrtY) | Iryna Limborska | Unsplash |
| ÉCLAT D'ÉTÉ | [Silver and crystal ball decors](https://unsplash.com/photos/silver-and-crystal-ball-ball-decors-JdXMOGUBBE8) | S O C I A L . C U T | Unsplash |
| LES JARDINS SECRETS | [Glowing string lights in garden](https://unsplash.com/photos/glowing-string-lights-in-garden-Q7S2_chkLCo) | Sergey Churikov | Unsplash |
| SILVER GALA | [Luxurious ballroom with chandeliers and white tables set for event](https://unsplash.com/photos/luxurious-ballroom-with-chandeliers-and-white-tables-set-for-event-cWWuX8wCKdA) | Lucas T Photography | Unsplash |

## Choix techniques

- Les images sont appelées depuis `images.unsplash.com` par les styles CSS **uniquement dans la démonstration** `efe-demo-server.mjs`, port 3001. La CSP n'autorise cette origine que pour `img-src` ; aucun script tiers ni identifiant n'est transmis.
- Les cartes utilisent un dégradé sombre en surimpression pour conserver une bonne lisibilité des titres, et un **fond CSS sans image** si la photographie est indisponible.
- Le logo EFE et la vitrine Red Carpet LVL3 d'origine restent inchangés.
- Ces images **ne sont pas** téléchargées et enregistrées dans Git : seules les références photographiques et crédits y sont enregistrés. Pour un lancement public fiable, télécharger des versions optimisées après revue des droits et les servir localement, en conservant les crédits.
- Le catalogue d'événements réel n'utilise **pas** la base de concepts fictifs, et aucun événement fictif n'est publié en SQLite.

**Ne pas faire croire** qu'une image d'Unsplash représente un événement organisé par EFE. Lors du passage à la mise en vente, utiliser de préférence les visuels officiels de l'organisateur et des photos de lieux réellement confirmés.
