const path = require('node:path');

// apps/web a sa propre config ESLint 9 (flat config, eslint.config.mjs,
// regles next/* y compris) ; le reste du monorepo (apps/api, packages/*,
// e2e) retombe sur la config racine ESLint 8 (.eslintrc.js). Un unique
// `eslint --fix` lance depuis la racine ne resout jamais les regles next/*
// (ex. @next/next/no-img-element) sur les fichiers web, et fait echouer le
// hook pre-commit meme quand le code n'a rien de casse (voir campagne de
// recette, correctif groupe avec B19-B31) : on route donc chaque fichier
// vers l'ESLint de son propre workspace, comme le fait deja `turbo lint`.
module.exports = {
  '*.{ts,tsx,js,jsx}': files => {
    const webFiles = [];
    const otherFiles = [];
    for (const file of files) {
      const rel = path.relative(process.cwd(), file).split(path.sep).join('/');
      (rel.startsWith('apps/web/') ? webFiles : otherFiles).push(file);
    }
    const quote = list => list.map(f => `"${f}"`).join(' ');
    const commands = [];
    if (webFiles.length > 0) {
      commands.push(`yarn workspace @repo/web eslint --fix ${quote(webFiles)}`);
    }
    if (otherFiles.length > 0) {
      commands.push(`eslint --fix ${quote(otherFiles)}`);
    }
    commands.push(`prettier --write ${quote(files)}`);
    return commands;
  },
  '*.{json,md,yml,yaml}': ['prettier --write'],
};
