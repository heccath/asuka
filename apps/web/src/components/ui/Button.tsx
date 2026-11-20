'use client';

import Link from 'next/link';
import {
  forwardRef,
  type AnchorHTMLAttributes,
  type ButtonHTMLAttributes,
  type FocusEvent,
  type ReactNode,
} from 'react';

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'value'> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'danger-soft' | 'outline' | 'tertiary';
  size?: 'md' | 'sm' | 'lg';
  isLoading?: boolean;
  icon?: ReactNode;
  value?: string;
  onFocus?: (e: FocusEvent<Element, Element>) => void;
  onBlur?: (e: FocusEvent<Element, Element>) => void;
}

export interface LinkButtonProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> {
  href: string;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'danger-soft' | 'outline' | 'tertiary';
  size?: 'sm' | 'md' | 'lg';
  icon?: ReactNode;
}

const baseClasses =
  'inline-flex items-center justify-center rounded-lg font-semibold transition-colors duration-150 ease-out select-none active:translate-y-px disabled:cursor-not-allowed disabled:opacity-60 disabled:active:translate-y-0';

// L'action principale est le vert de marque. Le rouge est réservé aux actions
// destructives (danger*) : un bouton « Se connecter » rouge se lit comme une alerte.
const variantClasses: Record<NonNullable<ButtonProps['variant']>, string> = {
  primary:
    'bg-accent-solid text-on-accent hover:bg-primary-700 active:bg-primary-800 shadow-red-glow',
  secondary: 'bg-surface text-ink border border-border hover:bg-subtle active:bg-subtle shadow-sm',
  ghost: 'text-muted hover:bg-subtle hover:text-ink active:bg-subtle',
  danger: 'bg-danger-solid text-white hover:brightness-110 active:brightness-95 shadow-red-glow',
  'danger-soft': 'bg-danger-bg text-danger hover:brightness-95',
  outline: 'border border-accent text-accent-hover hover:bg-accent-soft',
  tertiary: 'bg-accent-soft text-accent-hover hover:brightness-95',
};

const sizeClasses: Record<'sm' | 'md' | 'lg', string> = {
  sm: 'h-8 px-3 text-sm gap-1.5',
  md: 'h-10 px-4 text-sm gap-2',
  lg: 'h-12 px-6 text-base gap-2.5',
};

/** Bouton de l'application — `<button>` natif stylé par nos rôles sémantiques.
 *  L'API est inchangée (variant, size, isLoading, icon, onClick, disabled…).
 *
 *  Pourquoi un `<button>` natif plutôt que @heroui/react : HeroUI v3 injecte
 *  sa propre feuille de style qui redéfinit --muted / --surface / --background
 *  HORS de tout @layer, donc elle écrasait nos tokens (le texte secondaire
 *  devenait noir sur fond noir). Notre feuille est la seule source de vérité. */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'primary',
    size = 'md',
    isLoading = false,
    icon,
    className = '',
    children,
    disabled,
    type = 'button',
    ...rest
  }: ButtonProps,
  ref
) {
  return (
    <button
      ref={ref}
      className={`${baseClasses} ${variantClasses[variant]} ${sizeClasses[size]} ${className}`}
      type={type}
      disabled={disabled || isLoading}
      aria-busy={isLoading ? 'true' : undefined}
      {...rest}
    >
      {isLoading ? (
        // Même langage visuel que le Loader (ui/Loader.tsx) : anneau conique,
        // coloré par le texte du bouton via currentColor.
        <span
          aria-hidden
          className="animate-loader-orbit size-4 rounded-full"
          style={{
            background:
              'conic-gradient(from 0deg, transparent 0%, transparent 55%, currentColor 100%)',
            WebkitMask:
              'radial-gradient(farthest-side, transparent calc(100% - 2px), #000 calc(100% - 2px))',
            mask: 'radial-gradient(farthest-side, transparent calc(100% - 2px), #000 calc(100% - 2px))',
          }}
        />
      ) : (
        icon
      )}
      {children}
    </button>
  );
});

/** Lien stylé comme un bouton — navigation client (next/link), pas de <button> dans <a>. */
export function LinkButton({
  href,
  variant = 'primary',
  size = 'md',
  icon,
  className = '',
  children,
  ...rest
}: LinkButtonProps) {
  return (
    <Link
      href={href}
      className={`${baseClasses} ${variantClasses[variant]} ${sizeClasses[size]} ${className}`}
      {...rest}
    >
      {icon}
      {children}
    </Link>
  );
}
