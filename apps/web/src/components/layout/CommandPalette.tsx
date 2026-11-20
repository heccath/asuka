'use client';

// Palette de commandes (Ctrl/⌘ + K) : aller à n'importe quel écran en tapant
// quelques lettres. Les entrées viennent du menu déjà filtré par permissions :
// la palette ne montre jamais un écran que le serveur masque.
import { useRouter } from 'next/navigation';
import { useEffect, useId, useMemo, useRef, useState } from 'react';

import type { MenuGroup } from '../../lib/menu';

interface Item {
  label: string;
  group: string;
  route: string;
}

/** Retire les accents et la casse : « epargne » doit trouver « Épargne ». */
const normalize = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

export function CommandPalette({ groups }: { groups: MenuGroup[] }) {
  const router = useRouter();
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);

  const items = useMemo<Item[]>(
    () =>
      groups.flatMap(g => g.entries.map(e => ({ label: e.label, group: g.name, route: e.route }))),
    [groups]
  );
  const results = useMemo(() => {
    const q = normalize(query.trim());
    if (!q) return items;
    return items.filter(i => normalize(`${i.label} ${i.group}`).includes(q));
  }, [items, query]);

  const close = () => {
    setOpen(false);
    setQuery('');
    setActive(0);
  };

  // Raccourci global.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen(o => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  const go = (item: Item | undefined) => {
    if (!item) return;
    close();
    router.push(item.route);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive(a => Math.min(results.length - 1, a + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive(a => Math.max(0, a - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      go(results[active]);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Rechercher un écran (Ctrl K)"
        className="text-muted hover:bg-subtle border-border hidden h-9 items-center gap-2 rounded-lg border px-2.5 text-sm transition-colors sm:flex"
      >
        <svg aria-hidden className="size-4" viewBox="0 0 20 20" fill="currentColor">
          <path
            fillRule="evenodd"
            d="M9 3.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11ZM2 9a7 7 0 1 1 12.45 4.39l3.08 3.08a.75.75 0 1 1-1.06 1.06l-3.08-3.08A7 7 0 0 1 2 9Z"
            clipRule="evenodd"
          />
        </svg>
        <span className="hidden lg:inline">Rechercher</span>
        <kbd className="text-faint border-border hidden rounded border px-1.5 text-xs lg:inline">
          Ctrl K
        </kbd>
      </button>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Rechercher un écran"
        className="text-muted hover:bg-subtle grid size-10 place-items-center rounded-lg sm:hidden"
      >
        <svg aria-hidden className="size-5" viewBox="0 0 20 20" fill="currentColor">
          <path
            fillRule="evenodd"
            d="M9 3.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11ZM2 9a7 7 0 1 1 12.45 4.39l3.08 3.08a.75.75 0 1 1-1.06 1.06l-3.08-3.08A7 7 0 0 1 2 9Z"
            clipRule="evenodd"
          />
        </svg>
      </button>

      {open ? (
        <div className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-[12vh]">
          <button
            type="button"
            aria-label="Fermer la recherche"
            className="absolute inset-0 bg-black/50"
            onClick={close}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Rechercher un écran"
            onKeyDown={onKeyDown}
            className="border-hairline bg-surface shadow-pop relative w-full max-w-lg overflow-hidden rounded-xl border"
          >
            <input
              ref={inputRef}
              value={query}
              onChange={e => {
                setQuery(e.target.value);
                setActive(0);
              }}
              role="combobox"
              aria-expanded="true"
              aria-controls={listId}
              aria-activedescendant={results[active] ? `${listId}-${active}` : undefined}
              placeholder="Aller à… (clients, caisse, rôles)"
              className="text-ink placeholder:text-faint border-hairline h-12 w-full border-b bg-transparent px-4 text-sm focus:outline-none"
            />
            <ul id={listId} role="listbox" className="max-h-72 overflow-y-auto p-1.5">
              {results.length === 0 ? (
                <li className="text-muted px-3 py-6 text-center text-sm">
                  Aucun écran ne correspond à « {query} ».
                </li>
              ) : (
                results.map((item, i) => (
                  <li
                    key={item.route}
                    id={`${listId}-${i}`}
                    role="option"
                    aria-selected={i === active}
                    onMouseEnter={() => setActive(i)}
                    onClick={() => go(item)}
                    className={`flex cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm ${
                      i === active ? 'bg-subtle text-ink' : 'text-muted'
                    }`}
                  >
                    <span className="truncate font-medium">{item.label}</span>
                    <span className="text-faint shrink-0 text-xs">{item.group}</span>
                  </li>
                ))
              )}
            </ul>
          </div>
        </div>
      ) : null}
    </>
  );
}
