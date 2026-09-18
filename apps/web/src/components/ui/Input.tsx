'use client';

import { forwardRef, useId, type InputHTMLAttributes, type ReactNode } from 'react';

// `prefix` existe comme attribut HTML déprécié — on le redéclare en ReactNode.
export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'prefix'> {
  label?: string;
  hint?: string;
  error?: string;
  prefix?: ReactNode; // ex. devise « FCFA »
  suffix?: ReactNode;
}

/** Champ de saisie — label explicite + erreur reliée (aria-describedby). */
export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, hint, error, prefix, suffix, className = '', id, ...rest },
  ref
) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const hintId = `${inputId}-hint`;
  const errId = `${inputId}-error`;

  return (
    <div className="flex flex-col gap-1.5">
      {label ? (
        <label htmlFor={inputId} className="text-sm font-medium text-slate-300">
          {label}
        </label>
      ) : null}
      <div className="relative flex items-center">
        {prefix ? (
          <span className="pointer-events-none absolute left-3 text-sm text-slate-500">
            {prefix}
          </span>
        ) : null}
        <input
          ref={ref}
          id={inputId}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errId : hint ? hintId : undefined}
          className={`focus:ring-primary-500 focus:border-primary-500 h-10 w-full rounded-xl border bg-slate-950 text-sm text-slate-100 transition-colors placeholder:text-slate-500 focus:ring-2 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-950 ${
            error
              ? 'border-danger focus:border-danger focus:ring-danger/10'
              : 'border-slate-800 hover:border-slate-700'
          } ${prefix ? 'pl-12' : 'pl-3'} ${suffix ? 'pr-12' : 'pr-3'} ${className}`}
          {...rest}
        />
        {suffix ? (
          <span className="pointer-events-none absolute right-3 text-sm text-slate-500">
            {suffix}
          </span>
        ) : null}
      </div>
      {error ? (
        <p id={errId} role="alert" className="text-danger text-xs font-medium">
          {error}
        </p>
      ) : hint ? (
        <p id={hintId} className="text-xs text-slate-400">
          {hint}
        </p>
      ) : null}
    </div>
  );
});
