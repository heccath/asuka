import path from 'node:path';

import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Monorepo Yarn 4 PnP : pas de node_modules pour la détection automatique de
  // la racine — on indique explicitement la racine du workspace (Turbopack).
  turbopack: {
    root: path.join(__dirname, '..', '..'),
  },
};

export default nextConfig;
