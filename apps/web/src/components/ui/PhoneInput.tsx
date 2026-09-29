'use client';

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';

export interface Country {
  /** Code ISO 3166-1 alpha-2. */
  code: string;
  name: string;
  /** Indicatif international, avec « + ». */
  dial: string;
  /** Nombre de chiffres nationaux attendu. */
  digits: number;
  /** Découpage en groupes pour l'affichage. */
  groups: number[];
}

/** Pays couverts par la plateforme (UEMOA/CEDEAO + France). */
export const COUNTRIES: Country[] = [
  { code: 'SN', name: 'Sénégal', dial: '+221', digits: 9, groups: [2, 3, 2, 2] },
  { code: 'CI', name: "Côte d'Ivoire", dial: '+225', digits: 10, groups: [2, 2, 2, 2, 2] },
  { code: 'ML', name: 'Mali', dial: '+223', digits: 8, groups: [2, 2, 2, 2] },
  { code: 'BF', name: 'Burkina Faso', dial: '+226', digits: 8, groups: [2, 2, 2, 2] },
  { code: 'BJ', name: 'Bénin', dial: '+229', digits: 10, groups: [2, 2, 2, 2, 2] },
  { code: 'GN', name: 'Guinée', dial: '+224', digits: 9, groups: [3, 2, 2, 2] },
  { code: 'NE', name: 'Niger', dial: '+227', digits: 8, groups: [2, 2, 2, 2] },
  { code: 'TG', name: 'Togo', dial: '+228', digits: 8, groups: [2, 2, 2, 2] },
  { code: 'GM', name: 'Gambie', dial: '+220', digits: 7, groups: [3, 4] },
  { code: 'MR', name: 'Mauritanie', dial: '+222', digits: 8, groups: [2, 2, 2, 2] },
  { code: 'CM', name: 'Cameroun', dial: '+237', digits: 9, groups: [3, 3, 3] },
  { code: 'FR', name: 'France', dial: '+33', digits: 9, groups: [1, 2, 2, 2, 2] },
];

function findCountry(value: string): Country | undefined {
  return [...COUNTRIES]
    .sort((a, b) => b.dial.length - a.dial.length)
    .find(c => value.startsWith(c.dial));
}

/** Numéro complet valide ? Format attendu : indicatif + chiffres nationaux. */
export function isValidPhone(value: string): boolean {
  const c = findCountry(value);
  if (!c) return false;
  const rest = value.slice(c.dial.length);
  return new RegExp(`^\\d{${c.digits}}$`).test(rest);
}

/** Chiffres nationaux d'un numéro complet (sans indicatif). */
function nationalDigits(value: string): string {
  const c = findCountry(value);
  if (!c) return value.replace(/\D/g, '');
  return value.slice(c.dial.length).replace(/\D/g, '').slice(0, c.digits);
}

/** Regroupe les chiffres selon le plan national (« 771234567 » → « 77 123 45 67 »). */
export function groupDigits(digits: string, country: Country): string {
  const out: string[] = [];
  let i = 0;
  for (const g of country.groups) {
    if (i >= digits.length) break;
    out.push(digits.slice(i, i + g));
    i += g;
  }
  if (i < digits.length) out.push(digits.slice(i));
  return out.join(' ');
}

/* Drapeaux SVG simplifiés (les emoji drapeaux ne s'affichent pas sous Windows). */

const STAR_POINTS =
  '0,-1 .2245,-.309 .951,-.309 .363,.118 .588,.809 0,.382 -.588,.809 -.363,.118 -.951,-.309 -.2245,-.309';

function Star({ x, y, s, color }: { x: number; y: number; s: number; color: string }) {
  return (
    <polygon points={STAR_POINTS} transform={`translate(${x} ${y}) scale(${s})`} fill={color} />
  );
}

/** Petit drapeau 20×14 arrondi — tracés simplifiés mais fidèles aux dispositions. */
export function Flag({ code, className = '' }: { code: string; className?: string }) {
  const base = <rect width="20" height="14" className="fill-slate-200" />;
  let content: ReactNode = null;
  switch (code) {
    case 'SN':
      content = (
        <>
          <g>
            <rect width="6.67" height="14" className="fill-green-600" />
            <rect x="6.67" width="6.66" height="14" className="fill-yellow-400" />
            <rect x="13.33" width="6.67" height="14" className="fill-red-500" />
            <Star x={10} y={7} s={2} color="#15803d" />
          </g>
        </>
      );
      break;
    case 'ML':
      content = (
        <>
          <g>
            <rect width="6.67" height="14" className="fill-green-600" />
            <rect x="6.67" width="6.66" height="14" className="fill-yellow-400" />
            <rect x="13.33" width="6.67" height="14" className="fill-red-500" />
          </g>
        </>
      );
      break;
    case 'GN':
      content = (
        <>
          <g>
            <rect width="20" height="4.67" className="fill-red-500" />
            <rect y="4.67" width="20" height="4.66" className="fill-yellow-400" />
            <rect y="9.33" width="20" height="4.67" className="fill-green-600" />
          </g>
        </>
      );
      break;
    case 'CI':
      content = (
        <>
          <g>
            <rect width="20" height="4.67" className="fill-orange-500" />
            <rect y="4.67" width="20" height="4.66" className="fill-white" />
            <rect y="9.33" width="20" height="4.67" className="fill-green-600" />
          </g>
        </>
      );
      break;
    case 'NE':
      content = (
        <>
          <g>
            <rect width="20" height="4.67" className="fill-orange-500" />
            <rect y="4.67" width="20" height="4.66" className="fill-white" />
            <rect y="9.33" width="20" height="4.67" className="fill-green-600" />
            <circle cx="10" cy="7" r="1.4" className="fill-orange-500" />
          </g>
        </>
      );
      break;
    case 'BF':
      content = (
        <>
          <g>
            <rect width="20" height="7" className="fill-red-500" />
            <rect y="7" width="20" height="7" className="fill-green-600" />
            <Star x={10} y={7} s={1.8} color="#facc15" />
          </g>
        </>
      );
      break;
    case 'BJ':
      content = (
        <>
          <g>
            <rect width="7" height="14" className="fill-green-600" />
            <rect x="7" width="13" height="7" className="fill-yellow-400" />
            <rect x="7" y="7" width="13" height="7" className="fill-red-500" />
          </g>
        </>
      );
      break;
    case 'TG':
      content = (
        <>
          <g>
            {[0, 2, 4].map(i => (
              <rect key={i} y={i * 2.8} width="20" height="2.8" className="fill-green-600" />
            ))}
            {[1, 3].map(i => (
              <rect key={i} y={i * 2.8} width="20" height="2.8" className="fill-yellow-400" />
            ))}
            <rect width="8" height="5.6" className="fill-red-500" />
            <Star x={4} y={2.8} s={1.6} color="#ffffff" />
          </g>
        </>
      );
      break;
    case 'GM':
      content = (
        <>
          <g>
            <rect width="20" height="14" className="fill-blue-700" />
            <rect width="20" height="4" className="fill-red-500" />
            <rect y="10" width="20" height="4" className="fill-green-600" />
            <rect y="4" width="20" height="1" className="fill-white" />
            <rect y="9" width="20" height="1" className="fill-white" />
          </g>
        </>
      );
      break;
    case 'MR':
      content = (
        <>
          <g>
            <rect width="20" height="14" className="fill-green-700" />
            <circle cx="9.4" cy="7.6" r="3" className="fill-yellow-400" />
            <circle cx="10.6" cy="7.6" r="2.55" className="fill-green-700" />
            <Star x={10} y={3.6} s={1.4} color="#facc15" />
          </g>
        </>
      );
      break;
    case 'CM':
      content = (
        <>
          <g>
            <rect width="6.67" height="14" className="fill-green-600" />
            <rect x="6.67" width="6.66" height="14" className="fill-red-500" />
            <rect x="13.33" width="6.67" height="14" className="fill-yellow-400" />
            <Star x={10} y={7} s={1.8} color="#facc15" />
          </g>
        </>
      );
      break;
    case 'FR':
      content = (
        <>
          <g>
            <rect width="6.67" height="14" className="fill-blue-700" />
            <rect x="6.67" width="6.66" height="14" className="fill-white" />
            <rect x="13.33" width="6.67" height="14" className="fill-red-500" />
          </g>
        </>
      );
      break;
    default:
      content = null;
  }
  return (
    <svg
      viewBox="0 0 20 14"
      className={`h-3.5 w-5 shrink-0 overflow-hidden rounded-[2px] ring-1 ring-black/10 ${className}`}
      aria-hidden
      focusable="false"
    >
      {base}
      {content}
    </svg>
  );
}

export interface PhoneInputProps {
  label?: string;
  /** Numéro complet international compact (« +221771234567 ») ou chaîne vide. */
  value: string;
  onChange: (fullNumber: string) => void;
  defaultCountry?: string;
  placeholder?: string;
  error?: string;
  required?: boolean;
  disabled?: boolean;
  id?: string;
}

/** Saisie téléphone — sélecteur d'indicatif avec drapeau + format attendu
 *  affiché sous le champ (ex. « +221 77 123 45 67 »). Émet un numéro
 *  international compact sans espaces. */
export function PhoneInput({
  label,
  value,
  onChange,
  defaultCountry = 'SN',
  placeholder,
  error,
  required = false,
  disabled = false,
  id,
}: PhoneInputProps) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const hintId = `${inputId}-hint`;
  const errId = `${inputId}-error`;

  // Pays sélectionné : état interne, resynchronisé pendant le rendu si le
  // parent pose une valeur d'un autre pays (pré-remplissage) ; conservé si la
  // valeur est vide — changer de pays doit toujours avoir un effet visible.
  const [code, setCode] = useState(() => findCountry(value)?.code ?? defaultCountry);
  const [lastValue, setLastValue] = useState(value);
  {
    const c = findCountry(value);
    if (value !== lastValue) {
      setLastValue(value);
      if (c) setCode(c.code);
    }
  }

  const country = useMemo(() => COUNTRIES.find(c => c.code === code) ?? COUNTRIES[0], [code]);

  // Dropdown pays (listbox custom — les <option> natifs ne rendent pas de SVG).
  const [open, setOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const digits = nationalDigits(value);
  const example = groupDigits('9'.repeat(country.digits), country);

  function openList(): void {
    if (disabled) return;
    setActiveIdx(
      Math.max(
        0,
        COUNTRIES.findIndex(c => c.code === country.code)
      )
    );
    setOpen(true);
  }

  function pick(idx: number): void {
    const next = COUNTRIES[idx];
    if (!next) return;
    setCode(next.code);
    setOpen(false);
    btnRef.current?.focus();
    const trimmed = digits.slice(0, next.digits);
    onChange(trimmed ? `${next.dial}${trimmed}` : '');
  }

  function move(delta: number): void {
    setActiveIdx(i => (i + delta + COUNTRIES.length) % COUNTRIES.length);
  }

  useEffect(() => {
    if (!open) return;
    listRef.current?.children[activeIdx]?.scrollIntoView({ block: 'nearest' });
  }, [open, activeIdx]);

  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent): void {
      if (!rootRef.current?.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  function onTriggerKey(e: KeyboardEvent<HTMLButtonElement>): void {
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openList();
      }
      return;
    }
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        move(1);
        break;
      case 'ArrowUp':
        e.preventDefault();
        move(-1);
        break;
      case 'Home':
        e.preventDefault();
        setActiveIdx(0);
        break;
      case 'End':
        e.preventDefault();
        setActiveIdx(COUNTRIES.length - 1);
        break;
      case 'Enter':
        e.preventDefault();
        pick(activeIdx);
        break;
      case 'Escape':
      case 'Tab':
        setOpen(false);
        break;
      default:
        break;
    }
  }

  function onInput(e: ChangeEvent<HTMLInputElement>): void {
    const next = e.target.value.replace(/\D/g, '').slice(0, country.digits);
    onChange(next ? `${country.dial}${next}` : '');
  }

  return (
    <div className="flex flex-col gap-1.5">
      {label ? (
        <label htmlFor={inputId} className="text-ink text-sm font-medium">
          {label}
          {required ? (
            <span aria-hidden className="text-danger">
              {' '}
              *
            </span>
          ) : null}
        </label>
      ) : null}
      <div
        className={`focus-within:border-accent focus-within:ring-accent/20 bg-surface relative flex h-10 items-stretch rounded-xl border transition-colors focus-within:ring-2 ${
          error ? 'border-danger' : 'border-hairline hover:border-hairline'
        }`}
        ref={rootRef}
      >
        <button
          ref={btnRef}
          type="button"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-label="Indicatif du pays"
          onClick={() => (open ? setOpen(false) : openList())}
          onKeyDown={onTriggerKey}
          disabled={disabled}
          className={`bg-elevated hover:bg-elevated flex shrink-0 cursor-pointer items-center gap-1.5 border-r border-black/[0.06] pr-2 pl-2.5 transition-colors focus-visible:outline-2 disabled:cursor-not-allowed ${
            open ? 'rounded-tl-xl' : 'rounded-l-xl'
          }`}
        >
          <Flag code={country.code} />
          <svg
            aria-hidden
            className={`text-muted size-3 transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
            viewBox="0 0 20 20"
            fill="currentColor"
          >
            <path
              fillRule="evenodd"
              d="M5.23 7.21a.75.75 0 0 1 1.06.02L10 11.17l3.71-3.94a.75.75 0 1 1 1.08 1.04l-4.25 4.5a.75.75 0 0 1-1.08 0l-4.25-4.5a.75.75 0 0 1 .02-1.06Z"
              clipRule="evenodd"
            />
          </svg>
        </button>
        {open ? (
          <ul
            ref={listRef}
            role="listbox"
            aria-label="Pays"
            aria-activedescendant={`${inputId}-country-${COUNTRIES[activeIdx]?.code}`}
            className="shadow-pop bg-surface absolute top-full left-0 z-20 mt-1.5 max-h-64 w-64 overflow-y-auto overscroll-contain rounded-xl border border-black/[0.07] p-1"
          >
            {COUNTRIES.map((c, idx) => {
              const selected = c.code === country.code;
              const active = idx === activeIdx;
              return (
                <li
                  key={c.code}
                  id={`${inputId}-country-${c.code}`}
                  role="option"
                  aria-selected={selected}
                  onMouseDown={e => e.preventDefault()}
                  onClick={() => pick(idx)}
                  onMouseEnter={() => setActiveIdx(idx)}
                  className={`flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm ${
                    selected
                      ? 'bg-accent-soft text-accent-hover font-medium'
                      : active
                        ? 'bg-elevated text-ink'
                        : 'text-ink'
                  }`}
                >
                  <Flag code={c.code} />
                  <span className="min-w-0 flex-1 truncate">{c.name}</span>
                  <span className="text-muted tabular text-xs">{c.dial}</span>
                  {selected ? (
                    <svg
                      aria-hidden
                      className="text-accent-hover size-3.5"
                      viewBox="0 0 20 20"
                      fill="currentColor"
                    >
                      <path
                        fillRule="evenodd"
                        d="M16.7 5.3a1 1 0 0 1 0 1.4l-7.5 7.5a1 1 0 0 1-1.4 0l-3.5-3.5a1 1 0 1 1 1.4-1.4l2.8 2.79 6.8-6.8a1 1 0 0 1 1.4 0Z"
                        clipRule="evenodd"
                      />
                    </svg>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : null}
        <span className="text-muted grid place-items-center px-2.5 text-sm font-medium select-none">
          {country.dial}
        </span>
        <input
          id={inputId}
          type="tel"
          inputMode="numeric"
          autoComplete="tel-national"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errId : hintId}
          value={groupDigits(digits, country)}
          onChange={onInput}
          disabled={disabled}
          placeholder={placeholder ?? example}
          className="text-ink tabular placeholder:text-faint min-w-0 flex-1 bg-transparent py-0 pr-3 pl-2.5 text-sm focus:outline-none disabled:cursor-not-allowed"
        />
      </div>
      {error ? (
        <p id={errId} role="alert" className="text-danger text-xs font-medium">
          {error}
        </p>
      ) : (
        <p id={hintId} className="text-muted text-xs">
          Format :{' '}
          <span className="text-muted font-medium">
            {country.dial} {example}
          </span>
        </p>
      )}
    </div>
  );
}
