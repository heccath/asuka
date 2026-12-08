'use client';

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
} from 'react';

import type { SelectOption, SelectProps } from './Select';

export interface SearchableSelectProps extends Omit<
  SelectProps,
  'onChange' | 'value' | 'defaultValue' | 'multiple'
> {
  value?: string;
  onChange?: (e: ChangeEvent<HTMLSelectElement>) => void;
  disabled?: boolean;
  name?: string;
  required?: boolean;
}

/** Sélecteur avec champ de recherche, pour les listes longues (clients, contrats, comptes…).
 *  Même contrat que `Select` : `onChange(e)` reçoit un événement dont `e.target.value` est la
 *  valeur choisie, ce qui permet de le substituer à un `<select>` sans toucher au formulaire. */
export function SearchableSelect({
  label,
  hint,
  error,
  options,
  placeholder = 'Rechercher…',
  value = '',
  onChange,
  disabled,
  className = '',
  id,
  name,
  required,
}: SearchableSelectProps) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const listId = `${inputId}-list`;
  const errId = `${inputId}-error`;
  const hintId = `${inputId}-hint`;
  const wrapRef = useRef<HTMLDivElement>(null);

  const selected = options.find(o => o.value === value);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  const filtered = useMemo<SelectOption[]>(() => {
    const q = query.trim().toLocaleLowerCase('fr');
    if (!q) return options;
    return options.filter(o => o.label.toLocaleLowerCase('fr').includes(q));
  }, [options, query]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) {
        setOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const choose = (opt: SelectOption) => {
    setOpen(false);
    setQuery('');
    onChange?.({
      target: { value: opt.value },
    } as unknown as ChangeEvent<HTMLSelectElement>);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setActive(a => Math.min(a + 1, Math.max(filtered.length - 1, 0)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive(a => Math.max(a - 1, 0));
    } else if (e.key === 'Enter' && open && filtered[active]) {
      e.preventDefault();
      choose(filtered[active]);
    } else if (e.key === 'Escape') {
      setOpen(false);
      setQuery('');
    }
  };

  return (
    <div className="flex flex-col gap-1.5" ref={wrapRef}>
      {label ? (
        <label htmlFor={inputId} className="text-ink text-sm font-medium">
          {label}
        </label>
      ) : null}
      <div className="relative">
        <input
          id={inputId}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errId : hint ? hintId : undefined}
          aria-required={required || undefined}
          autoComplete="off"
          disabled={disabled}
          placeholder={selected ? selected.label : placeholder}
          value={open ? query : selected ? selected.label : ''}
          onFocus={() => {
            setOpen(true);
            setActive(0);
          }}
          onChange={e => {
            setQuery(e.target.value);
            setOpen(true);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
          className={`focus:ring-accent focus:border-accent bg-surface text-ink placeholder:text-faint disabled:bg-surface h-10 w-full rounded-xl border px-3 pr-9 text-sm transition-colors focus:ring-2 focus:outline-none disabled:cursor-not-allowed ${
            error
              ? 'border-danger focus:border-danger focus:ring-danger/10'
              : 'border-hairline hover:border-hairline'
          } ${className}`}
        />
        {name ? <input type="hidden" name={name} value={value} /> : null}
        <span
          aria-hidden
          className="text-muted pointer-events-none absolute top-1/2 right-3 -translate-y-1/2"
        >
          <svg className="size-4" viewBox="0 0 20 20" fill="currentColor">
            <path
              fillRule="evenodd"
              d="M5.23 7.21a.75.75 0 0 1 1.06.02L10 11.17l3.71-3.94a.75.75 0 1 1 1.08 1.04l-4.25 4.5a.75.75 0 0 1-1.08 0l-4.25-4.5a.75.75 0 0 1 .02-1.06Z"
              clipRule="evenodd"
            />
          </svg>
        </span>
        {open ? (
          <ul
            id={listId}
            role="listbox"
            className="border-hairline bg-surface absolute z-40 mt-1 max-h-64 w-full overflow-y-auto rounded-xl border py-1 shadow-lg"
          >
            {filtered.length === 0 ? (
              <li className="text-muted px-3 py-2 text-sm">Aucun résultat</li>
            ) : (
              filtered.map((opt, i) => (
                <li
                  key={opt.value}
                  role="option"
                  aria-selected={opt.value === value}
                  onMouseDown={e => {
                    e.preventDefault();
                    choose(opt);
                  }}
                  onMouseEnter={() => setActive(i)}
                  className={`cursor-pointer px-3 py-2 text-sm ${
                    i === active ? 'bg-accent-soft text-accent-hover' : 'text-ink'
                  } ${opt.value === value ? 'font-semibold' : ''}`}
                >
                  {opt.label}
                </li>
              ))
            )}
          </ul>
        ) : null}
      </div>
      {error ? (
        <p id={errId} role="alert" className="text-danger text-xs font-medium">
          {error}
        </p>
      ) : hint ? (
        <p id={hintId} className="text-muted text-xs">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
