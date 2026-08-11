// Config Prettier ESM — nécessaire sous Yarn PnP : le `require.resolve` interne
// de Prettier ne résout pas les plugins dans les configs JSON (.prettierrc) ;
// en import direct (ESM), la résolution passe par le loader PnP.
import * as prettierPluginTailwindcss from 'prettier-plugin-tailwindcss';

/** @type {import('prettier').Config} */
export default {
  semi: true,
  singleQuote: true,
  tabWidth: 2,
  trailingComma: 'es5',
  printWidth: 100,
  bracketSpacing: true,
  arrowParens: 'avoid',
  endOfLine: 'lf',
  plugins: [prettierPluginTailwindcss],
  overrides: [
    {
      files: '*.json',
      options: {
        tabWidth: 2,
      },
    },
  ],
};
