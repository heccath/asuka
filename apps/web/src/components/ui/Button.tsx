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
  'inline-flex items-center justify-center rounded-xl font-medium transition-all duration-150 ease-out select-none active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 disabled:active:scale-100';

const variantClasses: Record<NonNullable<ButtonProps['variant']>, string> = {
  primary: 'bg-danger text-white hover:bg-danger/90 active:bg-danger/80 shadow-red-glow',
  secondary:
    'bg-surface text-ink border border-hairline hover:bg-elevated active:bg-subtle shadow-sm',
  ghost: 'text-muted hover:bg-elevated active:bg-subtle',
  danger: 'bg-danger text-white hover:bg-danger/90 active:bg-danger/80 shadow-red-glow',
  'danger-soft': 'bg-danger/20 text-danger hover:bg-danger/30',
  outline: 'border border-danger hover:border-danger/80 text-danger hover:text-danger',
  tertiary: 'bg-danger/10 text-danger hover:bg-danger/20',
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
