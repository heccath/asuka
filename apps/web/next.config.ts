import path from 'node:path';

import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Monorepo Yarn 4 PnP : pas de node_modules pour la détection automatique de
  // la racine — on indique explicitement la racine du workspace (Turbopack).
  turbopack: {
    root: path.join(__dirname, '..', '..'),
  },
  // Campagne de recette 2 IMF (temporaire) : permet de construire/démarrer
  // une seconde instance dans un dossier .next distinct, sans toucher au
  // défaut. À retirer une fois la campagne terminée.
  ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),
};

export default nextConfig;
