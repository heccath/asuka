'use client';

import { Button as HeroButton } from '@heroui/react';
import Link from 'next/link';
import {
  forwardRef,
  type AnchorHTMLAttributes,
  type ButtonHTMLAttributes,
  type ComponentProps,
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
    'bg-slate-950 text-slate-300 border border-slate-800/60 hover:bg-slate-900 active:bg-slate-800/80 shadow-sm',
  ghost: 'text-slate-400 hover:bg-slate-900 active:bg-slate-800',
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

/* HeroUI v3 n'expose que primary|secondary|tertiary|outline|ghost|danger.
   `danger-soft` est notre variant maison : on le pose via `tertiary` (le plus
   proche visuellement) puis on réimpose nos classes, qui passent après. */
const herouiVariant: Record<
  NonNullable<ButtonProps['variant']>,
  'primary' | 'secondary' | 'tertiary' | 'outline' | 'ghost' | 'danger'
> = {
  primary: 'primary',
  secondary: 'secondary',
  ghost: 'ghost',
  danger: 'danger',
  'danger-soft': 'tertiary',
  outline: 'outline',
  tertiary: 'tertiary',
};

/** Bouton Hero UI — remplace le composant custom.
 *  API compatibilité : variant, size, loading, icon, enfants maintenus. */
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
    <HeroButton
      ref={ref}
      variant={herouiVariant[variant]}
      size={size}
      isDisabled={disabled || isLoading}
      // baseClasses + variant + size : sans cela le composant perd toute la
      // charte dark (les classes HeroUI seules resteraient sur sa palette).
      className={`${baseClasses} ${variantClasses[variant]} ${sizeClasses[size]} ${className}`}
      type={type}
      aria-busy={isLoading ? 'true' : undefined}
      {...(rest as ComponentProps<typeof HeroButton>)}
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
    </HeroButton>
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
