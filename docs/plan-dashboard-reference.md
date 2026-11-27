# Plan : tableau de bord inspiré de la référence Pinterest (clair et sombre)

Référence : https://pin.it/5uUTQlJwK (épingle « Dashboard with green color / Dark and green
dashboard ui design with cards »). Lue dans le navigateur ; l'image est partiellement masquée
par la fenêtre de connexion de Pinterest, donc la description ci-dessous couvre ce qui est
visible. Les valeurs de couleur sont des estimations à l'œil, à valider sur les écrans.

## 1. Ce que montre la référence

- **Fond** : quasi noir teinté de vert, cartes légèrement plus claires, bordures très fines.
- **Accent** : un vert vif, utilisé avec parcimonie (courbes, barres, pastilles de progression).
- **Ligne du haut** : des indicateurs en gros chiffres, avec une variation en pourcentage et
  une mini-courbe. Un bloc « solde » en grand à gauche.
- **Corps** : graphique en courbe ou en barres sur la largeur, un anneau de répartition, des
  barres horizontales de progression.
- **Bas** : un tableau de lignes avec pastilles de statut et montants alignés à droite.
- **Navigation** : une colonne d'icônes à gauche, une barre de recherche en haut.

## 2. Ce que nous avons déjà (et qu'on garde)

| Référence                 | Chez nous aujourd'hui                               | Décision                                                            |
| ------------------------- | --------------------------------------------------- | ------------------------------------------------------------------- |
| Colonne d'icônes          | Menu texte groupé (Pilotage, Clients, Crédits…)     | **Garder le menu texte**, ajouter un mode réduit (icônes) en option |
| Barre de recherche        | Recherche Ctrl K, sélecteur d'agence, notifications | Garder, c'est déjà le même principe                                 |
| Gros chiffres + variation | Bandeau `StatStrip` sans variation ni courbe        | Ajouter variation et mini-courbe                                    |
| Graphique principal       | Barres empilées par structure seulement             | Ajouter une courbe dans le temps                                    |
| Anneau de répartition     | Absent (retiré en phase précédente)                 | Réintroduire, accessible (valeur écrite à côté)                     |
| Tableau d'activité        | Liste « Activité récente »                          | Transformer en tableau avec statut                                  |
| Onglets                   | Aucun sur le tableau de bord                        | Ajouter des onglets par domaine (voir §3)                           |

## 3. Onglets du tableau de bord (adaptés à nos menus)

Les onglets reprennent les grands groupes du menu, pour que le tableau de bord soit la
vue synthétique de chaque domaine :

1. **Vue d'ensemble** : indicateurs clés, courbe du portefeuille, répartition, à traiter.
2. **Crédit** : demandes par statut, décaissements du mois, impayés, contrats.
3. **Épargne** : épargne collectée, mobilisation, retraits, comptes actifs.
4. **Caisse** : encaissements et décaissements du jour, caisses ouvertes, écarts.
5. **Recouvrement** : impayés par ancienneté, relances, contentieux.

Les onglets utilisent le composant `Tabs` existant. Le choix est mémorisé par utilisateur
(préférence locale, pas de données sensibles).

## 4. Données nécessaires (point bloquant)

La courbe et les variations demandent des **séries dans le temps**. L'API ne fournit que des
totaux à l'instant présent. Il faut donc :

- un endpoint `GET /api/v1/reporting/series` qui renvoie, par mois (et par jour pour la caisse),
  encours, épargne, décaissements, impayés, avec le même périmètre (agence) que les autres KPI ;
- calculé à partir des tables existantes (écritures comptables, échéances, soldes), en lecture
  seule, testé sur une base de référence ;
- **pas de courbe inventée** : tant que l'historique manque (nouvelle installation), la carte
  affiche « historique insuffisant » au lieu d'une courbe fausse.

## 5. Thème clair et sombre

Les rôles de couleur existent déjà (`canvas`, `surface`, `ink`, `hairline`…). On ajoute des
jetons dédiés aux graphiques, définis dans les deux thèmes :

| Jeton                          | Sombre (défaut)                       | Clair                           |
| ------------------------------ | ------------------------------------- | ------------------------------- |
| `--chart-1` (série principale) | vert malachite clair, par ex. #35A57F | vert malachite, par ex. #0F7556 |
| `--chart-2` (série secondaire) | ocre, #E0B252                         | ocre foncé, #8A5F0C             |
| `--chart-grid`                 | blanc à 8 %                           | noir à 8 %                      |
| `--chart-glow`                 | halo vert à 25 %                      | aucun                           |
| `--card-edge`                  | bordure blanche à 8 %                 | bordure gris-vert               |

Règles : aucune valeur de couleur codée en dur dans les composants graphiques ; contrastes
vérifiés AA dans les deux thèmes ; chaque graphique a sa valeur écrite en texte (la couleur
ne porte jamais l'information seule).

> **Phase 1 faite (2026-11-22)** : jetons `--chart-1/2/3`, `--chart-grid`, `--card-edge` définis
> en clair et en sombre (`apps/web/src/styles/tokens.css`). Contrastes mesurés : 5,0 à 9,4:1 sur
> les fonds des deux thèmes (seuil WCAG 1.4.11 : 3:1). Tests web 92/92.

## 6. Composants à créer

- `KpiTile` : libellé, valeur, unité, variation (flèche + texte), mini-courbe.
- `TrendChart` : courbe SVG avec axes, survol accessible (clavier + lecteur d'écran).
- `RingChart` : anneau de répartition, légende avec valeurs.
- `ProgressRow` : barre horizontale libellée (taux de mobilisation, conversion).
- `StatusTable` : tableau avec pastilles de statut (réutilise `DataTable`).

## 7. Étapes et vérifications

1. **Jetons** de thème pour les graphiques (clair et sombre), test de contraste.
2. **`KpiTile` et `ProgressRow`** sur la vue d'ensemble, en démo puis en réel.
3. **Endpoint de séries** (API, tests sur base réelle).
4. **`TrendChart` et `RingChart`**, branchés sur l'endpoint, avec état « historique insuffisant ».
5. **Onglets** : Crédit, Épargne, Caisse, Recouvrement, chacun avec ses indicateurs.
6. **Contrôle visuel** : clair et sombre, à 390, 820 et 1440 px, capture à chaque étape.
7. **Tests** : composants (rendu, valeur écrite, pas de couleur seule), API (séries), lint et
   typecheck verts.

## 8. Ce qu'on ne copie pas

On reprend la **structure et l'ambiance** (sombre, vert, cartes, courbes), pas le design exact
d'une épingle : nos couleurs restent le vert malachite et notre typographie (Bricolage Grotesque,
Public Sans). Pas d'images ni de logo de tiers.

## 9. Effort estimé

- Jetons et composants visuels : 3 à 4 j-h.
- Endpoint de séries et tests : 2 à 3 j-h.
- Onglets et contrôle clair/sombre : 3 à 4 j-h.
- **Total : 8 à 11 j-h**, ±30 %.

## 10. Décisions à confirmer

1. Onglets : les cinq proposés, ou seulement Vue d'ensemble et Crédit pour commencer ?
2. Menu : garder le menu texte (recommandé), ou ajouter un mode icônes ?
3. Préférence de thème : sombre par défaut (comme aujourd'hui), ou suivre le système ?

## État d'avancement (2026-11-22)

- **Phase 1 — jetons de thème** : faite. Clair et sombre, contrastes 5,0 à 9,4:1.
- **Phase 2 — indicateurs** : faite. `KpiTile` avec variation écrite et mini-courbe, sur la vue d'ensemble, l'épargne et le crédit.
- **Phase 3 — séries dans le temps** : faite. `GET /api/v1/reporting/series` (12 mois : décaissements, remboursements, épargne nette ; `hasHistory`), tests API.
- **Phase 4 — graphiques** : faite. `TrendChart` (courbes, valeurs en texte, tableau masqué pour les lecteurs d'écran), `RingChart`, `Sparkline`. Sans historique : message, pas de courbe vide. Tests web.
- **Phase 5 — onglets et contrôle** : faite. Cinq onglets (Vue d'ensemble, Crédit, Épargne, Caisse, Recouvrement). Clair et sombre vérifiés sur bureau et mobile (390 px).

Choix retenus par défaut, à confirmer : cinq onglets ; menu texte conservé ; thème sombre par défaut.

## Alignement sur la capture de référence (2026-11-22, seconde passe)

Disposition reprise : barre latérale sombre ; trois indicateurs (un sombre à gauche) ; grand
graphique en colonnes avec barre en surbrillance et étiquette ; carte d'accent vert pâle à droite
avec encours total et deux lignes (crédit, épargne) ; tableau par agence ; carte sombre de
répartition ; à traiter et activité. Clair et sombre vérifiés, bureau et mobile.

Écarts volontaires avec la capture :

- pas de carte géographique : nous n'avons pas de données géographiques ; la carte sombre
  présente la répartition par agence à la place ;
- pas de mini-courbes par agence : l'API ne fournit pas de séries par agence ;
- menu texte conservé (pas de rail d'icônes seul) ;
- le bouton « Nouvelle demande » tient la place de « Add Custom Widget ».
