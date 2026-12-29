import type { ButtonHTMLAttributes, ReactNode } from 'react';

type ButtonVariant = 'primary' | 'secondary' | 'light' | 'ghost' | 'danger';
type ButtonSize = 'sm' | 'md' | 'lg';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  children: ReactNode;
}

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    'btn-cut bg-[#4F8CFF] text-[#FFFFFF] hover:bg-[#3B7DF5] focus-visible:ring-[#4F8CFF]',
  secondary:
    'btn-cut-border text-[#FFFFFF] focus-visible:ring-[#8B5CF6]',
  light:
    'btn-cut bg-[#FFFFFF] text-[#000000] hover:bg-white/90 font-semibold focus-visible:ring-[#FFFFFF]',
  ghost:
    'btn-cut bg-transparent text-[#A1A1AA] hover:text-[#FFFFFF] hover:bg-white/[0.06] focus-visible:ring-[#4F8CFF]',
  danger:
    'btn-cut bg-red-950/75 text-red-100 hover:bg-red-900/85 border border-red-500/40 focus-visible:ring-red-400',
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: 'btn-cut-sm min-h-[40px] sm:min-h-0 sm:h-9 px-4 text-xs',
  md: 'h-10 px-5 text-sm',
  lg: 'h-11 px-6 text-sm',
};

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled,
  className = '',
  children,
  type = 'button',
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center gap-2 font-medium tracking-[0.01em] whitespace-nowrap shrink-0 transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-[#000000] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${variantClasses[variant]} ${sizeClasses[size]} ${className}`}
      {...props}
    >
      {loading && (
        <span
          aria-hidden="true"
          className="h-3.5 w-3.5 rounded-full border-2 border-current border-t-transparent animate-spin"
        />
      )}
      {children}
    </button>
  );
}
