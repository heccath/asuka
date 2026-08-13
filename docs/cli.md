# CLI nexu-app

`nexu-app` est un outil en ligne de commande qui **crée et maintient les projets
monorepo Nexu**. Dans le cadre du projet **asuka**, il est installé **globalement**
(version 2.0.5) et sert d'outil de maintenance : il ne fait pas partie du dépôt.

## Installation

```bash
npm install -g nexu-app

# Vérifier
nexu-app --version
```

## Commandes

### `nexu-app init [project-name]`

Crée un nouveau projet Nexu (déjà fait pour asuka — il a servi à initialiser le monorepo).

```bash
nexu-app init mon-projet        # nouveau projet
nexu-app init .                 # dans le dossier courant
```

Options : `-t, --template <template>` · `--skip-install` · `--skip-git`.

### `nexu-app update`

Met à jour un projet existant avec les dernières évolutions du template Nexu.
**C'est la commande la plus utile pour asuka** : elle synchronise les fichiers de
configuration, scripts, workflows et packages avec la dernière version du template.

```bash
nexu-app update                 # tout mettre à jour (par défaut)
nexu-app update --preview       # voir les différences avant d'appliquer
nexu-app update --dry-run       # simuler sans modifier
```

Options de sélection :

| Option               | Description                                |
| -------------------- | ------------------------------------------ |
| `-p, --packages`     | Packages partagés uniquement               |
| `-c, --config`       | Fichiers de configuration uniquement       |
| `-w, --workflows`    | Workflows GitHub uniquement                |
| `-s, --services`     | Services Docker uniquement                 |
| `--scripts`          | Dossier `scripts/` uniquement              |
| `-d, --dependencies` | Dépendances du `package.json` uniquement   |
| `--all`              | Tout (comportement par défaut)             |
| `--dry-run`          | Affiche les changements sans les appliquer |
| `--preview`          | Affiche les différences détaillées avant   |

Fonctionnement : détection des fichiers ajoutés / modifiés / supprimés par rapport au
template, sélection interactive, puis mise à jour. Si le `package.json` est modifié,
l'installation des dépendances est relancée automatiquement.

### `nexu-app add <component>`

Ajoute un composant au projet.

```bash
nexu-app add package            # nouveau package partagé dans packages/
nexu-app add package --name logger   # avec un nom précis
nexu-app add service            # nouveau service Docker
```

| Composant | Description                                     |
| --------- | ----------------------------------------------- |
| `package` | Ajoute un package partagé (`packages/<nom>/`)   |
| `service` | Ajoute un service Docker (PostgreSQL, Redis, …) |

## Workflow typique pour asuka

```bash
# 1. (déjà fait) Initialiser le monorepo
nexu-app init .

# 2. Créer les applications avec les scripts du projet
yarn generate:app web next 3000
yarn generate:app api express 4004

# 3. Ajouter les packages partagés utiles
nexu-app add package --name logger
nexu-app add package --name types
nexu-app add package --name utils

# 4. Mettre à jour le projet quand le template évolue
nexu-app update --preview   # vérifier d'abord
nexu-app update             # appliquer
```

## Différences avec les docs génériques du template

Les docs d'origine du template décrivaient le **développement interne du CLI**
(structure `src/commands/`, templates, publication npm). Ces éléments **ne concernent
pas asuka** : ici, `nexu-app` est un outil externe installé globalement, et le projet
est géré avec **Yarn** (pas pnpm).

## Dépannage

| Problème                        | Solution                                         |
| ------------------------------- | ------------------------------------------------ |
| `nexu-app: command not found`   | `npm install -g nexu-app`                        |
| Update ne détecte pas le projet | Vérifier la présence de `turbo.json` à la racine |
| Conflits lors de l'update       | Faire un commit propre avant, puis `--preview`   |
