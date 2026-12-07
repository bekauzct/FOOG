import * as React from 'react';
import { cn } from '@/lib/cn';

type Variant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger' | 'accent';
type Size = 'sm' | 'md' | 'lg' | 'icon';

const variants: Record<Variant, string> = {
  primary: 'bg-forest-700 text-white hover:bg-forest-800 dark:bg-forest-500 dark:hover:bg-forest-400 dark:text-charcoal-950',
  secondary: 'bg-cream-200 text-charcoal-900 hover:bg-cream-300 dark:bg-charcoal-800 dark:text-charcoal-100 dark:hover:bg-charcoal-700',
  outline: 'border border-cream-300 bg-white text-charcoal-900 hover:bg-cream-100 dark:border-charcoal-700 dark:bg-charcoal-900 dark:text-charcoal-100 dark:hover:bg-charcoal-800',
  ghost: 'text-charcoal-700 hover:bg-cream-200 dark:text-charcoal-200 dark:hover:bg-charcoal-800',
  danger: 'bg-clay-600 text-white hover:bg-clay-500',
  accent: 'bg-wheat-400 text-charcoal-950 hover:bg-wheat-300',
};
const sizes: Record<Size, string> = {
  sm: 'h-8 px-3 text-xs',
  md: 'h-9 px-4 text-sm',
  lg: 'h-11 px-5 text-sm',
  icon: 'h-9 w-9',
};

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { className, variant = 'primary', size = 'md', loading, disabled, children, ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50',
        variants[variant],
        sizes[size],
        className,
      )}
      {...props}
    >
      {loading && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-r-transparent" aria-hidden />}
      {children}
    </button>
  );
});
