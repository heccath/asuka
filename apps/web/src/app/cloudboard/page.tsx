// CloudBoard — page de démonstration d'un dashboard « Cloud Storage / File
// Management » (brief design UI). Page autonome, hors garde d'authentification,
// pour évaluer la direction visuelle (violet SaaS, coins très arrondis,
// ombres douces) avant décision. Rien n'est branché sur le back-office.
'use client';

import { useState } from 'react';

// ---------------------------------------------------------------------------
// Utilitaires
// ---------------------------------------------------------------------------

const AVATAR_COLORS = [
  'from-violet-500 to-purple-500',
  'from-sky-500 to-blue-600',
  'from-rose-500 to-pink-600',
  'from-emerald-500 to-teal-600',
  'from-amber-500 to-orange-600',
] as const;

function Avatar({
  initials,
  className = 'size-8 text-[10px]',
}: {
  initials: string;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={`ring-elevated grid shrink-0 place-items-center rounded-full bg-gradient-to-br font-semibold text-white ring-2 ${AVATAR_COLORS[(initials.charCodeAt(0) + initials.charCodeAt(1)) % AVATAR_COLORS.length]} ${className}`}
    >
      {initials}
    </span>
  );
}

function AvatarStack({ people, extra }: { people: string[]; extra?: string }) {
  return (
    <span
      className="flex items-center"
      aria-label={`${people.length} collaborateurs${extra ? ` + ${extra}` : ''}`}
    >
      {people.slice(0, 3).map((p, i) => (
        <span key={p} className={i > 0 ? '-ml-2' : ''}>
          <Avatar initials={p} />
        </span>
      ))}
      {extra ? (
        <span className="bg-elevated text-muted ring-elevated -ml-2 grid size-8 place-items-center rounded-full text-[10px] font-semibold ring-2">
          +{extra}
        </span>
      ) : null}
    </span>
  );
}

function StatusBadge({ kind }: { kind: 'shared' | 'restricted' }) {
  return kind === 'shared' ? (
    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-600">
      <svg aria-hidden className="size-3" viewBox="0 0 20 20" fill="currentColor">
        <path d="M13 4.5a2 2 0 1 1 .5 3.94v1.31a5 5 0 0 1-7 4.54V15a2 2 0 1 1-1.5-3.5v.25a3.5 3.5 0 0 0 7 0V8.44A2 2 0 0 1 13 4.5Z" />
      </svg>
      Shared
    </span>
  ) : (
    <span className="bg-elevated text-muted inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold">
      <svg aria-hidden className="size-3" viewBox="0 0 20 20" fill="currentColor">
        <path
          fillRule="evenodd"
          d="M10 1a4.5 4.5 0 0 0-4.5 4.5V9H5a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6a2 2 0 0 0-2-2h-.5V5.5A4.5 4.5 0 0 0 10 1Zm3 8V5.5a3 3 0 1 0-6 0V9h6Z"
          clipRule="evenodd"
        />
      </svg>
      Restricted
    </span>
  );
}

/** Icône d'application colorée dans un carré arrondi blanc. */
function AppIcon({
  kind,
  className = 'size-11 rounded-2xl text-base',
}: {
  kind: 'word' | 'excel' | 'figma' | 'pdf' | 'docs' | 'sheets' | 'slides' | 'image';
  className?: string;
}) {
  const base = `shadow-sm grid shrink-0 place-items-center bg-surface ring-1 ring-hairline ${className}`;
  switch (kind) {
    case 'word':
      return (
        <span aria-hidden className={`${base} bg-blue-600`}>
          <span className="font-display text-sm font-bold text-white">W</span>
        </span>
      );
    case 'excel':
      return (
        <span aria-hidden className={`${base} bg-emerald-600`}>
          <span className="font-display text-sm font-bold text-white">X</span>
        </span>
      );
    case 'pdf':
      return (
        <span aria-hidden className={`${base} bg-rose-600`}>
          <span className="font-display text-sm font-bold text-white">PDF</span>
        </span>
      );
    case 'docs':
      return (
        <span aria-hidden className={`${base} bg-blue-500`}>
          <svg className="size-5 text-white" viewBox="0 0 20 20" fill="currentColor">
            <path
              fillRule="evenodd"
              d="M4.5 2.5A1.5 1.5 0 0 1 6 1h8a1.5 1.5 0 0 1 1.5 1.5v15A1.5 1.5 0 0 1 14 19H6a1.5 1.5 0 0 1-1.5-1.5v-15ZM8 5.5a.75.75 0 0 0 0 1.5h4a.75.75 0 0 0 0-1.5H8Zm-.75 4.25A.75.75 0 0 1 8 9h4a.75.75 0 0 1 0 1.5H8a.75.75 0 0 1-.75-.75ZM8 12.5a.75.75 0 0 0 0 1.5h2.5a.75.75 0 0 0 0-1.5H8Z"
              clipRule="evenodd"
            />
          </svg>
        </span>
      );
    case 'sheets':
      return (
        <span aria-hidden className={`${base} bg-emerald-500`}>
          <svg className="size-5 text-white" viewBox="0 0 20 20" fill="currentColor">
            <path d="M5 3.5A1.5 1.5 0 0 1 6.5 2h3.7a1.5 1.5 0 0 1 1.06.44l2.9 2.9A1.5 1.5 0 0 1 15 6.4v10.1A1.5 1.5 0 0 1 13.5 18h-7A1.5 1.5 0 0 1 5 16.5v-13Zm2 3.25A.75.75 0 0 1 7.75 6h4.5a.75.75 0 0 1 0 1.5h-4.5A.75.75 0 0 1 7 6.75Zm0 2.5a.75.75 0 0 1 .75-.75h4.5a.75.75 0 0 1 0 1.5h-4.5a.75.75 0 0 1-.75-.75Zm0 2.5a.75.75 0 0 1 .75-.75h4.5a.75.75 0 0 1 0 1.5h-4.5a.75.75 0 0 1-.75-.75Z" />
          </svg>
        </span>
      );
    case 'slides':
      return (
        <span aria-hidden className={`${base} bg-orange-500`}>
          <svg className="size-5 text-white" viewBox="0 0 20 20" fill="currentColor">
            <path d="M3.5 3A1.5 1.5 0 0 1 5 1.5h10A1.5 1.5 0 0 1 16.5 3v10A1.5 1.5 0 0 1 15 14.5H5A1.5 1.5 0 0 1 3.5 13V3Zm1.5 2.75v5.5a1.5 1.5 0 0 0 1.5 1.5h7.5A1.5 1.5 0 0 0 15.5 11V5.75A1.5 1.5 0 0 0 14 4.25H6.5A1.5 1.5 0 0 0 5 5.75Zm7.25 5.5a2.25 2.25 0 1 0 0-4.5 2.25 2.25 0 0 0 0 4.5Z" />
          </svg>
        </span>
      );
    case 'image':
      return (
        <span aria-hidden className={`${base} bg-fuchsia-500`}>
          <svg className="size-5 text-white" viewBox="0 0 20 20" fill="currentColor">
            <path
              fillRule="evenodd"
              d="M1 5.25A2.25 2.25 0 0 1 3.25 3h13.5A2.25 2.25 0 0 1 19 5.25v9.5A2.25 2.25 0 0 1 16.75 17H3.25A2.25 2.25 0 0 1 1 14.75v-9.5Zm4.5 2a1.75 1.75 0 1 0 0-3.5 1.75 1.75 0 0 0 0 3.5Zm10.03 1.47a.75.75 0 0 1 1.22.17l1.25 2.5v3.86a.75.75 0 0 1-.75.75H3.25a.75.75 0 0 1-.75-.75v-2.86l2.22-2.22a.75.75 0 0 1 1.06 0l1.72 1.72 3.9-3.9a.75.75 0 0 1 1.06 0l3.08 3.08.99-.35Z"
              clipRule="evenodd"
            />
          </svg>
        </span>
      );
    case 'figma':
      return (
        <span aria-hidden className={base}>
          <svg className="size-5" viewBox="0 0 38 57">
            <path fill="#1ABCFE" d="M19 28.5a9.5 9.5 0 1 1 19 0 9.5 9.5 0 0 1-19 0Z" />
            <path fill="#0ACF83" d="M0 47.5A9.5 9.5 0 0 1 9.5 38H19v9.5a9.5 9.5 0 1 1-19 0Z" />
            <path fill="#FF7262" d="M19 0v19h9.5a9.5 9.5 0 1 0 0-19H19Z" />
            <path fill="#F24E1E" d="M0 9.5A9.5 9.5 0 0 0 9.5 19H19V0H9.5A9.5 9.5 0 0 0 0 9.5Z" />
            <path fill="#A259FF" d="M0 28.5A9.5 9.5 0 0 0 9.5 38H19V19H9.5A9.5 9.5 0 0 0 0 28.5Z" />
          </svg>
        </span>
      );
  }
}

// ---------------------------------------------------------------------------
// Sidebar
// ---------------------------------------------------------------------------

interface TreeItem {
  name: string;
  type: 'folder' | 'file';
  app?: 'word' | 'excel' | 'figma' | 'pdf' | 'slides' | 'image';
  children?: TreeItem[];
}

const STARRED_TREE: TreeItem[] = [
  {
    name: 'Design Team',
    type: 'folder',
    children: [
      { name: 'Brand Guidelines.docx', type: 'file', app: 'word' },
      { name: 'Website Mockups.fig', type: 'file', app: 'figma' },
      {
        name: 'Marketing Playbook',
        type: 'folder',
        children: [{ name: 'Q3 Campaign.pptx', type: 'file', app: 'slides' }],
      },
    ],
  },
  {
    name: 'Project Assets',
    type: 'folder',
    children: [{ name: 'Logo Pack.zip', type: 'file', app: 'image' }],
  },
  {
    name: 'Client Reports',
    type: 'folder',
    children: [{ name: 'Q2 Report.pdf', type: 'file', app: 'pdf' }],
  },
];

function FolderIcon({ open }: { open: boolean }) {
  return (
    <svg
      aria-hidden
      className={`size-4 shrink-0 text-violet-400 transition-transform ${open ? 'rotate-90' : ''}`}
      viewBox="0 0 20 20"
      fill="currentColor"
    >
      <path
        fillRule="evenodd"
        d="M7.21 14.77a.75.75 0 0 1 .02-1.06L11.17 10 7.23 6.29a.75.75 0 1 1 1.04-1.08l4.5 4.25a.75.75 0 0 1 0 1.08l-4.5 4.25a.75.75 0 0 1-1.06-.02Z"
        clipRule="evenodd"
      />
    </svg>
  );
}

function FileGlyph({
  kind,
  size = 'size-3.5',
}: {
  kind: NonNullable<TreeItem['app']>;
  size?: string;
}) {
  const colors: Record<NonNullable<TreeItem['app']>, string> = {
    word: 'text-blue-500',
    excel: 'text-emerald-500',
    figma: 'text-orange-500',
    pdf: 'text-rose-500',
    slides: 'text-amber-500',
    image: 'text-fuchsia-500',
  };
  return (
    <svg
      aria-hidden
      className={`${size} shrink-0 ${colors[kind]}`}
      viewBox="0 0 20 20"
      fill="currentColor"
    >
      <path
        fillRule="evenodd"
        d="M4.5 2.5A1.5 1.5 0 0 1 6 1h8a1.5 1.5 0 0 1 1.5 1.5v15A1.5 1.5 0 0 1 14 19H6a1.5 1.5 0 0 1-1.5-1.5v-15Z"
        clipRule="evenodd"
      />
      <path
        fill="#fff"
        d="M8 5.5a.75.75 0 0 1 .75-.75h2.5a.75.75 0 0 1 0 1.5h-2.5A.75.75 0 0 1 8 5.5Zm0 3a.75.75 0 0 1 .75-.75h4a.75.75 0 0 1 0 1.5h-4A.75.75 0 0 1 8 8.5Zm0 3a.75.75 0 0 1 .75-.75h2.5a.75.75 0 0 1 0 1.5h-2.5A.75.75 0 0 1 8 11.5Z"
      />
    </svg>
  );
}

function TreeRow({ item, depth }: { item: TreeItem; depth: number }) {
  const [open, setOpen] = useState(depth === 0 && item.name === 'Design Team');
  const hasChildren = (item.children?.length ?? 0) > 0;

  return (
    <li>
      <div className="flex items-center gap-1.5">
        {hasChildren ? (
          <button
            type="button"
            aria-expanded={open}
            aria-label={`${open ? 'Replier' : 'Déplier'} ${item.name}`}
            onClick={() => setOpen(v => !v)}
            className="hover:bg-subtle grid size-5 shrink-0 place-items-center rounded text-violet-300"
          >
            <FolderIcon open={open} />
          </button>
        ) : (
          <span className="size-5 shrink-0" />
        )}
        {item.type === 'folder' ? (
          <svg
            aria-hidden
            className="size-3.5 shrink-0 text-violet-400"
            viewBox="0 0 20 20"
            fill="currentColor"
          >
            <path d="M2 5.5A2.5 2.5 0 0 1 4.5 3h3.06a2.5 2.5 0 0 1 1.98 1l.98 1.26a.5.5 0 0 0 .4.2h4.58A2.5 2.5 0 0 1 18 8v6.5A2.5 2.5 0 0 1 15.5 17h-11A2.5 2.5 0 0 1 2 14.5v-9Z" />
          </svg>
        ) : (
          <FileGlyph kind={item.app ?? 'word'} />
        )}
        <span
          className={`truncate text-[13px] ${item.type === 'folder' ? 'font-medium text-white' : 'text-muted'}`}
        >
          {item.name}
        </span>
      </div>
      {hasChildren && open ? (
        <ul className={`border-hairline relative ml-[9px] space-y-1 border-l pt-1 pl-3`}>
          {item.children!.map(child => (
            <TreeRow key={child.name} item={child} depth={depth + 1} />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

function RocketIllustration() {
  return (
    <svg aria-hidden className="mx-auto size-16" viewBox="0 0 80 80" fill="none">
      <defs>
        <linearGradient id="rocket-g" x1="0" y1="0" x2="80" y2="80">
          <stop stopColor="#A855F7" />
          <stop offset="1" stopColor="#7C3AED" />
        </linearGradient>
      </defs>
      <circle cx="40" cy="40" r="32" fill="url(#rocket-g)" opacity="0.25" />
      <circle cx="40" cy="40" r="20" fill="url(#rocket-g)" opacity="0.18" />
      <g transform="translate(40 40) rotate(-45) translate(-40 -40)">
        <ellipse cx="40" cy="62" rx="10" ry="14" fill="#A855F7" />
        <ellipse cx="40" cy="66" rx="12" ry="10" fill="#7C3AED" />
        <path d="M40 18c6 6 8 14 6 22l-12-6c-2-8 0-16 6-16Z" fill="#C084FC" />
        <path d="M40 18c-6 6-8 14-6 22l12-6c2-8 0-16-6-16Z" fill="#E9D5FF" />
        <circle cx="40" cy="36" r="4" fill="#7C3AED" />
        <circle cx="40" cy="36" r="1.6" fill="#fff" />
      </g>
    </svg>
  );
}

const RAIL_ICONS: { label: string; d: string }[] = [
  {
    label: 'Vue d’ensemble',
    d: 'M3 4.5A1.5 1.5 0 0 1 4.5 3h3A1.5 1.5 0 0 1 9 4.5v3A1.5 1.5 0 0 1 7.5 9h-3A1.5 1.5 0 0 1 3 7.5v-3Zm8 0A1.5 1.5 0 0 1 12.5 3h3A1.5 1.5 0 0 1 17 4.5v3a1.5 1.5 0 0 1-1.5 1.5h-3A1.5 1.5 0 0 1 11 7.5v-3ZM3 12.5A1.5 1.5 0 0 1 4.5 11h3a1.5 1.5 0 0 1 1.5 1.5v3A1.5 1.5 0 0 1 7.5 17h-3A1.5 1.5 0 0 1 3 15.5v-3Zm8 0a1.5 1.5 0 0 1 1.5-1.5h3a1.5 1.5 0 0 1 1.5 1.5v3a1.5 1.5 0 0 1-1.5 1.5h-3a1.5 1.5 0 0 1-1.5-1.5v-3Z',
  },
  {
    label: 'Cible',
    d: 'M10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm0-3a5 5 0 1 0 0-10 5 5 0 0 0 0 10Zm0-3a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z',
  },
  {
    label: 'Téléchargements',
    d: 'M10.75 2.75a.75.75 0 0 0-1.5 0v8.44L6.44 8.34a.75.75 0 1 0-1.06 1.06l4.25 4.25a.75.75 0 0 0 1.06 0l4.25-4.25a.75.75 0 1 0-1.06-1.06l-2.81 2.81V2.75ZM4.75 16.25a.75.75 0 0 0 0 1.5h10.5a.75.75 0 0 0 0-1.5H4.75Z',
  },
  {
    label: 'Corbeille',
    d: 'M7.5 3.75A1.5 1.5 0 0 1 9 2.25h2a1.5 1.5 0 0 1 1.5 1.5v.75H16a.75.75 0 0 1 0 1.5h-.75l-.72 10.1a2.25 2.25 0 0 1-2.25 2.15h-6.56a2.25 2.25 0 0 1-2.25-2.15l-.72-10.1H4a.75.75 0 0 1 0-1.5h3.5v-.75ZM9.75 6.75a.75.75 0 0 1 .75.75v6a.75.75 0 0 1-1.5 0v-6a.75.75 0 0 1 .75-.75Zm2.25.75v6a.75.75 0 0 0 1.5 0v-6a.75.75 0 0 0-1.5 0Z',
  },
  {
    label: 'Notifications',
    d: 'M10 2a6 6 0 0 0-6 6c0 1.887-.042 3.296-1.115 4.355a1.25 1.25 0 0 0 .855 2.145h3.76a3 3 0 0 0 6 0h3.76a1.25 1.25 0 0 0 .855-2.145C16.042 11.296 16 9.887 16 8a6 6 0 0 0-6-6Zm0 13a1.5 1.5 0 0 1-1.35-.9h2.7A1.5 1.5 0 0 1 10 15Z',
  },
];

function Sidebar() {
  return (
    <aside className="sticky top-0 hidden h-screen w-[300px] shrink-0 bg-gradient-to-br from-[#1A1225] to-[#2D1B3D] lg:flex">
      {/* Rail d'icônes vertical */}
      <nav
        aria-label="Navigation rapide"
        className="border-hairline flex w-12 shrink-0 flex-col items-center gap-1 border-r py-5"
      >
        {RAIL_ICONS.map((icon, i) => (
          <button
            key={icon.label}
            type="button"
            aria-label={icon.label}
            className={`grid size-9 place-items-center rounded-xl transition-colors ${
              i === 0
                ? 'bg-violet-500/20 text-violet-300'
                : 'hover:bg-subtle text-violet-200/40 hover:text-violet-200'
            }`}
          >
            <svg aria-hidden className="size-5" viewBox="0 0 20 20" fill="currentColor">
              <path fillRule="evenodd" d={icon.d} clipRule="evenodd" />
            </svg>
          </button>
        ))}
      </nav>

      {/* Contenu principal de la sidebar */}
      <div className="flex min-w-0 flex-1 flex-col px-4 py-5">
        {/* Marque + collapse */}
        <div className="flex items-center justify-between px-1">
          <div className="flex items-center gap-2.5">
            <span className="grid size-9 place-items-center rounded-xl bg-gradient-to-br from-violet-500 to-fuchsia-500 shadow-lg shadow-violet-500/30">
              <svg
                aria-hidden
                className="size-5 text-white"
                viewBox="0 0 20 20"
                fill="currentColor"
              >
                <path d="M9.25 3.5a2 2 0 0 1 3.56 1.14 4.5 4.5 0 0 1 4.17 4.19A3 3 0 0 1 15 15H7a4 4 0 0 1-1.2-7.84A4.25 4.25 0 0 1 9.25 3.5Z" />
              </svg>
            </span>
            <span className="font-display text-[15px] font-semibold text-white">Dashboard</span>
          </div>
          <button
            type="button"
            aria-label="Réduire la sidebar"
            className="text-faint hover:bg-subtle hover:text-ink grid size-7 place-items-center rounded-lg"
          >
            <svg aria-hidden className="size-4" viewBox="0 0 20 20" fill="currentColor">
              <path
                fillRule="evenodd"
                d="M3 5a.75.75 0 0 1 .75-.75h12.5a.75.75 0 0 1 0 1.5H3.75A.75.75 0 0 1 3 5Zm0 5a.75.75 0 0 1 .75-.75h8.5a.75.75 0 0 1 0 1.5h-8.5A.75.75 0 0 1 3 10Zm0 5a.75.75 0 0 1 .75-.75h12.5a.75.75 0 0 1 0 1.5H3.75A.75.75 0 0 1 3 15Z"
                clipRule="evenodd"
              />
            </svg>
          </button>
        </div>

        {/* Recherche */}
        <div className="mt-5">
          <label className="relative block">
            <span className="sr-only">Rechercher des fichiers</span>
            <svg
              aria-hidden
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-violet-200/40"
              viewBox="0 0 20 20"
              fill="currentColor"
            >
              <path
                fillRule="evenodd"
                d="M9 3.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11ZM2 9a7 7 0 1 1 12.45 4.39l3.33 3.33a.75.75 0 1 1-1.06 1.06l-3.33-3.33A7 7 0 0 1 2 9Z"
                clipRule="evenodd"
              />
            </svg>
            <input
              type="search"
              placeholder="Search"
              className="bg-subtle text-ink placeholder:text-faint h-9 w-full rounded-xl pr-14 pl-9 text-sm transition-colors outline-none focus:bg-white/15 focus:ring-2 focus:ring-violet-400/50"
            />
            <kbd className="bg-subtle text-muted absolute top-1/2 right-2.5 -translate-y-1/2 rounded-md px-1.5 py-0.5 text-[10px] font-semibold">
              ⌘K
            </kbd>
          </label>
        </div>

        {/* Menu principal */}
        <nav aria-label="Menu principal" className="mt-5">
          <div className="rounded-2xl bg-violet-500/20 p-1.5 ring-1 ring-violet-400/20">
            <p className="flex items-center gap-2.5 rounded-xl bg-gradient-to-r from-violet-500 to-purple-500 px-3 py-2 text-sm font-semibold text-white shadow-lg shadow-violet-500/25">
              <svg aria-hidden className="size-4" viewBox="0 0 20 20" fill="currentColor">
                <path d="M3 4.5A1.5 1.5 0 0 1 4.5 3h11A1.5 1.5 0 0 1 17 4.5v9A1.5 1.5 0 0 1 15.5 15H9.24l-3.6 3.1a.75.75 0 0 1-1.24-.57V15H4.5A1.5 1.5 0 0 1 3 13.5v-9Z" />
              </svg>
              Overview
            </p>
            <ul className="mt-1 space-y-0.5">
              <li>
                <span className="flex items-center justify-between rounded-xl px-3 py-1.5 text-[13px] text-violet-100">
                  My Overview
                  <svg
                    aria-hidden
                    className="size-3.5 text-violet-300"
                    viewBox="0 0 20 20"
                    fill="currentColor"
                  >
                    <path
                      fillRule="evenodd"
                      d="M7.21 14.77a.75.75 0 0 1 .02-1.06L11.17 10 7.23 6.29a.75.75 0 1 1 1.04-1.08l4.5 4.25a.75.75 0 0 1 0 1.08l-4.5 4.25a.75.75 0 0 1-1.06-.02Z"
                      clipRule="evenodd"
                    />
                  </svg>
                </span>
              </li>
              <li>
                <span className="flex items-center justify-between rounded-xl px-3 py-1.5 text-[13px] text-violet-100">
                  Recent Activity
                  <span className="grid min-w-5 place-items-center rounded-full bg-fuchsia-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                    5
                  </span>
                </span>
              </li>
            </ul>
          </div>
        </nav>

        {/* Starred Files */}
        <div className="mt-5 min-h-0 flex-1 overflow-y-auto">
          <p className="px-2 text-[11px] font-semibold tracking-widest text-violet-200/40 uppercase">
            Starred Files
          </p>
          <ul className="mt-2 space-y-0.5">
            {STARRED_TREE.map(item => (
              <TreeRow key={item.name} item={item} depth={0} />
            ))}
          </ul>
        </div>

        {/* New Folder */}
        <button
          type="button"
          className="hover:text-ink mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-violet-300/30 py-2 text-[13px] font-medium text-violet-200/70 transition-colors hover:border-violet-300/60"
        >
          <svg aria-hidden className="size-4" viewBox="0 0 20 20" fill="currentColor">
            <path d="M10.75 4.75a.75.75 0 0 0-1.5 0v4.5h-4.5a.75.75 0 0 0 0 1.5h4.5v4.5a.75.75 0 0 0 1.5 0v-4.5h4.5a.75.75 0 0 0 0-1.5h-4.5v-4.5Z" />
          </svg>
          New Folder
        </button>

        {/* Carte promo */}
        <div className="bg-subtle ring-hairline relative mt-4 overflow-hidden rounded-2xl p-4 text-center ring-1">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0"
            style={{
              backgroundImage:
                'radial-gradient(60% 50% at 50% 0%, rgb(168 85 247 / 0.25), transparent 70%)',
            }}
          />
          <RocketIllustration />
          <p className="relative mt-2 text-sm font-semibold text-white">Trial Ending Soon!</p>
          <p className="relative mt-1 text-[11px] leading-relaxed text-violet-200/50">
            Upgrade now to unlock unlimited storage and advanced sharing.
          </p>
          <button
            type="button"
            className="relative mt-3 w-full rounded-xl bg-gradient-to-r from-violet-500 to-purple-500 py-2 text-[13px] font-semibold text-white shadow-lg shadow-violet-500/25 transition-transform hover:scale-[1.02]"
          >
            Upgrade to Pro
          </button>
        </div>
      </div>
    </aside>
  );
}

// ---------------------------------------------------------------------------
// Panneau principal
// ---------------------------------------------------------------------------

const RECENT_FILES: { name: string; type: 'word' | 'excel' | 'figma' | 'pdf'; meta: string }[] = [
  { name: 'Brand Guidelines.docx', type: 'word', meta: '2.4 MB · Edited 5m ago' },
  { name: 'Q3 Financials.xlsx', type: 'excel', meta: '1.8 MB · Edited 12m ago' },
  { name: 'Website Mockups.fig', type: 'figma', meta: '8.6 MB · Edited 24m ago' },
  { name: 'Investor Deck.pdf', type: 'pdf', meta: '12 MB · Edited 1h ago' },
];

function RecentFileCard({ file }: { file: (typeof RECENT_FILES)[number] }) {
  return (
    <article className="group border-hairline bg-surface rounded-3xl border p-3 shadow-sm transition-shadow hover:shadow-lg">
      <div className="bg-elevated relative mb-3 h-24 overflow-hidden rounded-2xl">
        <div
          aria-hidden
          className="absolute inset-0 opacity-60 blur-[18px]"
          style={{
            backgroundImage:
              file.type === 'word'
                ? 'linear-gradient(135deg, #dbeafe, #bfdbfe)'
                : file.type === 'excel'
                  ? 'linear-gradient(135deg, #d1fae5, #a7f3d0)'
                  : file.type === 'figma'
                    ? 'linear-gradient(135deg, #fce7f3, #ede9fe)'
                    : 'linear-gradient(135deg, #ffe4e6, #fecdd3)',
          }}
        />
        <span
          aria-hidden
          className="absolute top-1/2 left-1/2 size-10 -translate-x-1/2 -translate-y-1/2 opacity-80 blur-sm"
        >
          <AppIcon kind={file.type} className="size-10 rounded-xl" />
        </span>
      </div>
      <div className="flex items-center gap-2.5">
        <AppIcon kind={file.type} />
        <div className="min-w-0 flex-1">
          <p className="text-ink truncate text-[13px] font-semibold">{file.name}</p>
          <p className="text-muted text-[11px]">{file.meta}</p>
        </div>
      </div>
      <button
        type="button"
        className="mt-3 w-full rounded-xl bg-gradient-to-r from-violet-500 to-purple-500 py-1.5 text-[12px] font-semibold text-white opacity-0 shadow-sm transition-opacity group-hover:opacity-100"
      >
        See details
      </button>
    </article>
  );
}

interface SharedFolder {
  name: string;
  items: string;
  dark?: boolean;
  icon: 'figma' | 'word' | 'excel';
  people: string[];
  extra?: string;
}

const SHARED_FOLDERS: SharedFolder[] = [
  {
    name: 'Design Team',
    items: '12 items · 2.4GB',
    dark: true,
    icon: 'figma',
    people: ['AD', 'BK', 'CM'],
    extra: '9',
  },
  {
    name: 'Marketing Assets',
    items: '28 items · 4.1GB',
    icon: 'word',
    people: ['JD', 'SM'],
    extra: '6',
  },
  {
    name: 'Finance Reports',
    items: '8 items · 1.2GB',
    icon: 'excel',
    people: ['ET', 'RA', 'NP'],
    extra: '3',
  },
];

function SharedFolderCard({ folder }: { folder: SharedFolder }) {
  return (
    <article
      className={`group relative overflow-hidden rounded-3xl p-5 shadow-sm transition-shadow hover:shadow-lg ${
        folder.dark
          ? 'bg-gradient-to-br from-[#2D1B3D] to-[#4C2A63] text-white'
          : 'border-hairline bg-surface border'
      }`}
    >
      {folder.dark ? (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0"
          style={{
            backgroundImage:
              'radial-gradient(70% 60% at 90% 0%, rgb(168 85 247 / 0.35), transparent 70%)',
          }}
        />
      ) : null}
      <div className="relative flex items-start justify-between">
        <AppIcon kind={folder.icon} />
        <span
          aria-hidden
          className={`grid size-8 place-items-center rounded-xl transition-opacity ${
            folder.dark ? 'bg-subtle text-violet-200' : 'bg-elevated text-muted'
          }`}
        >
          <svg className="size-4" viewBox="0 0 20 20" fill="currentColor">
            <path
              fillRule="evenodd"
              d="M2 3.75A.75.75 0 0 1 2.75 3h14.5a.75.75 0 0 1 0 1.5H2.75A.75.75 0 0 1 2 3.75Zm2 3.5A.75.75 0 0 1 4.75 6.5h10.5a.75.75 0 0 1 0 1.5H4.75A.75.75 0 0 1 4 7.25Zm-1.25 4a.75.75 0 0 1 .75-.75h11a.75.75 0 0 1 0 1.5h-11a.75.75 0 0 1-.75-.75ZM9 15.5a.75.75 0 0 1 .75-.75h5.5a.75.75 0 0 1 0 1.5h-5.5a.75.75 0 0 1-.75-.75Z"
              clipRule="evenodd"
            />
          </svg>
        </span>
      </div>
      <p
        className={`relative mt-4 text-[15px] font-semibold ${folder.dark ? 'text-white' : 'text-ink'}`}
      >
        {folder.name}
      </p>
      <p className={`relative text-xs ${folder.dark ? 'text-violet-200/60' : 'text-muted'}`}>
        {folder.items}
      </p>
      <div className="relative mt-4 flex items-center justify-between">
        <AvatarStack people={folder.people} extra={folder.extra} />
        <button
          type="button"
          aria-label={`Ouvrir ${folder.name}`}
          className={`grid size-8 place-items-center rounded-xl transition-colors ${
            folder.dark
              ? 'bg-subtle text-ink hover:bg-elevated'
              : 'bg-elevated text-muted hover:bg-subtle'
          }`}
        >
          <svg aria-hidden className="size-4" viewBox="0 0 20 20" fill="currentColor">
            <path
              fillRule="evenodd"
              d="M7.21 14.77a.75.75 0 0 1 .02-1.06L11.17 10 7.23 6.29a.75.75 0 1 1 1.04-1.08l4.5 4.25a.75.75 0 0 1 0 1.08l-4.5 4.25a.75.75 0 0 1-1.06-.02Z"
              clipRule="evenodd"
            />
          </svg>
        </button>
      </div>
    </article>
  );
}

interface OpenedRow {
  name: string;
  type: 'word' | 'excel' | 'figma' | 'pdf' | 'docs' | 'sheets';
  status: 'shared' | 'restricted';
  modified: string;
  size: string;
  owner: string;
}

const OPENED_ROWS: OpenedRow[] = [
  {
    name: 'Brand Guidelines.docx',
    type: 'word',
    status: 'shared',
    modified: 'Aug 12, 2026',
    size: '2.4 MB',
    owner: 'AK',
  },
  {
    name: 'Q3 Financials.xlsx',
    type: 'excel',
    status: 'restricted',
    modified: 'Aug 11, 2026',
    size: '1.8 MB',
    owner: 'JS',
  },
  {
    name: 'Website Mockups.fig',
    type: 'figma',
    status: 'shared',
    modified: 'Aug 10, 2026',
    size: '8.6 MB',
    owner: 'ML',
  },
  {
    name: 'Investor Deck.pdf',
    type: 'pdf',
    status: 'shared',
    modified: 'Aug 09, 2026',
    size: '12 MB',
    owner: 'EP',
  },
  {
    name: 'Product Roadmap.docx',
    type: 'docs',
    status: 'restricted',
    modified: 'Aug 08, 2026',
    size: '1.1 MB',
    owner: 'TN',
  },
  {
    name: 'Team Budget.xlsx',
    type: 'sheets',
    status: 'restricted',
    modified: 'Aug 07, 2026',
    size: '940 KB',
    owner: 'RS',
  },
];

const OPENED_TABS = ['Recently Opened', 'Shared Documents', 'Shared Folders'] as const;

function OpenedTable() {
  const [tab, setTab] = useState<(typeof OPENED_TABS)[number]>('Recently Opened');
  const [checked, setChecked] = useState<Set<string>>(new Set());

  const toggle = (name: string) => {
    setChecked(prev => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  return (
    <section className="border-hairline bg-surface rounded-3xl border shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4">
        <div className="bg-elevated flex items-center gap-1 rounded-xl p-1">
          {OPENED_TABS.map(t => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={`rounded-lg px-3 py-1.5 text-[13px] font-medium transition-colors ${
                tab === t ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink'
              }`}
            >
              {t}
            </button>
          ))}
        </div>
        <div className="text-muted flex items-center gap-2">
          <svg aria-hidden className="size-4" viewBox="0 0 20 20" fill="currentColor">
            <path
              fillRule="evenodd"
              d="M3 4a1 1 0 0 1 1-1h12a1 1 0 0 1 .707 1.707L12 9.414V13a1 1 0 0 1-.293.707l-2 2A1 1 0 0 1 8 15V9.414L3.293 4.707A1 1 0 0 1 3 4Z"
              clipRule="evenodd"
            />
          </svg>
          Filter
        </div>
      </div>

      <div className="overflow-x-auto px-2 pt-2">
        <table className="w-full min-w-[640px] border-collapse text-left">
          <thead>
            <tr className="text-muted text-[11px] tracking-wider uppercase">
              <th className="w-10 px-3 py-2" />
              <th className="px-3 py-2 font-semibold">Name</th>
              <th className="px-3 py-2 font-semibold">Status</th>
              <th className="px-3 py-2 font-semibold">Modified</th>
              <th className="px-3 py-2 font-semibold">Size</th>
              <th className="px-3 py-2 font-semibold">Owner</th>
            </tr>
          </thead>
          <tbody className="divide-hairline divide-y">
            {OPENED_ROWS.map(row => (
              <tr
                key={row.name}
                className={`transition-colors ${checked.has(row.name) ? 'bg-violet-50/60' : 'hover:bg-elevated'}`}
              >
                <td className="px-3 py-2.5">
                  <input
                    type="checkbox"
                    aria-label={`Sélectionner ${row.name}`}
                    checked={checked.has(row.name)}
                    onChange={() => toggle(row.name)}
                    className="bg-surface border-hairline size-4 rounded accent-violet-600"
                  />
                </td>
                <td className="px-3 py-2.5">
                  <span className="flex items-center gap-3">
                    <AppIcon kind={row.type} className="size-9 rounded-xl" />
                    <span className="text-ink text-[13px] font-medium">{row.name}</span>
                  </span>
                </td>
                <td className="px-3 py-2.5">
                  <StatusBadge kind={row.status} />
                </td>
                <td className="text-muted px-3 py-2.5 text-[13px]">{row.modified}</td>
                <td className="text-muted px-3 py-2.5 text-[13px]">{row.size}</td>
                <td className="px-3 py-2.5">
                  <Avatar initials={row.owner} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export default function CloudboardPage() {
  return (
    <div className="bg-canvas text-ink flex min-h-screen">
      <Sidebar />

      {/* Panneau principal */}
      <main className="min-w-0 flex-1">
        {/* Header : breadcrumb + stockage */}
        <header className="border-hairline bg-canvas/90 sticky top-0 z-30 border-b backdrop-blur">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-4 sm:px-8">
            <nav aria-label="Fil d'Ariane" className="flex items-center gap-1.5 text-sm">
              <span className="text-ink font-medium">Dashboard</span>
              <svg
                aria-hidden
                className="text-ink size-3.5"
                viewBox="0 0 20 20"
                fill="currentColor"
              >
                <path
                  fillRule="evenodd"
                  d="M7.21 14.77a.75.75 0 0 1 .02-1.06L11.17 10 7.23 6.29a.75.75 0 1 1 1.04-1.08l4.5 4.25a.75.75 0 0 1 0 1.08l-4.5 4.25a.75.75 0 0 1-1.06-.02Z"
                  clipRule="evenodd"
                />
              </svg>
              <span className="text-muted">Overview</span>
              <svg
                aria-hidden
                className="text-ink size-3.5"
                viewBox="0 0 20 20"
                fill="currentColor"
              >
                <path
                  fillRule="evenodd"
                  d="M7.21 14.77a.75.75 0 0 1 .02-1.06L11.17 10 7.23 6.29a.75.75 0 1 1 1.04-1.08l4.5 4.25a.75.75 0 0 1 0 1.08l-4.5 4.25a.75.75 0 0 1-1.06-.02Z"
                  clipRule="evenodd"
                />
              </svg>
              <span className="font-medium text-violet-600">Recent Activity</span>
            </nav>

            <div className="flex items-center gap-3">
              <span className="grid size-8 place-items-center rounded-xl bg-gradient-to-br from-violet-500 to-purple-500">
                <svg
                  aria-hidden
                  className="size-4 text-white"
                  viewBox="0 0 20 20"
                  fill="currentColor"
                >
                  <path d="M9.25 3.5a2 2 0 0 1 3.56 1.14 4.5 4.5 0 0 1 4.17 4.19A3 3 0 0 1 15 15H7a4 4 0 0 1-1.2-7.84A4.25 4.25 0 0 1 9.25 3.5Z" />
                </svg>
              </span>
              <div className="min-w-44">
                <div className="flex items-baseline justify-between text-[11px]">
                  <span className="text-ink font-semibold">Basic Storage</span>
                  <span className="text-muted">50GB/100GB</span>
                </div>
                <div
                  role="progressbar"
                  aria-valuenow={50}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label="Stockage utilisé : 50 %"
                  className="bg-subtle mt-1 h-1.5 overflow-hidden rounded-full"
                >
                  <div className="h-full w-1/2 rounded-full bg-gradient-to-r from-violet-500 to-purple-500" />
                </div>
              </div>
              <Avatar initials="AK" />
            </div>
          </div>
        </header>

        <div className="mx-auto max-w-6xl space-y-8 px-5 py-8 sm:px-8">
          {/* Recent edited */}
          <section>
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h1 className="text-ink text-xl font-semibold tracking-tight">Recent edited</h1>
                <p className="text-muted mt-0.5 text-[13px]">
                  Files you have edited recently across all projects.
                </p>
              </div>
              <button
                type="button"
                className="text-[13px] font-semibold text-violet-600 hover:text-violet-700"
              >
                See all
              </button>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {RECENT_FILES.map(file => (
                <RecentFileCard key={file.name} file={file} />
              ))}
            </div>
          </section>

          {/* Shared folders */}
          <section>
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-ink text-xl font-semibold tracking-tight">Shared Folders</h2>
                <p className="text-muted mt-0.5 text-[13px]">
                  Folders shared with your team and collaborators.
                </p>
              </div>
              <button
                type="button"
                className="text-[13px] font-semibold text-violet-600 hover:text-violet-700"
              >
                See all
              </button>
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              {SHARED_FOLDERS.map(folder => (
                <SharedFolderCard key={folder.name} folder={folder} />
              ))}
            </div>
          </section>

          {/* Recently opened */}
          <section>
            <div className="mb-4">
              <h2 className="text-ink text-xl font-semibold tracking-tight">Recently Opened</h2>
              <p className="text-muted mt-0.5 text-[13px]">
                Your most recent files, documents and folders.
              </p>
            </div>
            <OpenedTable />
          </section>
        </div>
      </main>
    </div>
  );
}
