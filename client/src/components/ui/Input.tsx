import {
  useId,
  type InputHTMLAttributes,
  type ReactNode,
  type Ref,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  error?: string;
  hint?: string;
}

export function Input({
  label,
  error,
  hint,
  id,
  className = '',
  'aria-describedby': ariaDescribedBy,
  ...props
}: InputProps) {
  const generatedId = useId();
  const inputId = id || generatedId;
  const feedbackId = `${inputId}-feedback`;
  const describedBy = [ariaDescribedBy, error || hint ? feedbackId : undefined]
    .filter(Boolean)
    .join(' ') || undefined;

  return (
    <div className="space-y-1.5">
      <label
        htmlFor={inputId}
        className="block text-sm font-medium text-[#FFFFFF] tracking-[0.01em]"
      >
        {label}
      </label>
      <input
        id={inputId}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={`w-full rounded-lg bg-[#0B1020]/90 backdrop-blur-md border px-3.5 py-2.5 text-sm text-[#FFFFFF] placeholder:text-[#A1A1AA]/70 transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF]/80 ${
          error ? 'border-red-500/70' : 'border-white/10 hover:border-white/20'
        } ${className}`}
        {...props}
      />
      {error ? (
        <p id={feedbackId} role="alert" className="text-xs text-red-400">
          {error}
        </p>
      ) : hint ? (
        <p id={feedbackId} className="text-xs text-[#A1A1AA]">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  error?: string;
  hint?: string;
  ref?: Ref<HTMLTextAreaElement>;
}

export function Textarea({
  label,
  error,
  hint,
  id,
  className = '',
  'aria-describedby': ariaDescribedBy,
  ...props
}: TextareaProps) {
  const generatedId = useId();
  const inputId = id || generatedId;
  const feedbackId = `${inputId}-feedback`;
  const describedBy = [ariaDescribedBy, error || hint ? feedbackId : undefined]
    .filter(Boolean)
    .join(' ') || undefined;

  return (
    <div className="space-y-1.5">
      {label && (
        <label
          htmlFor={inputId}
          className="block text-sm font-medium text-[#FFFFFF] tracking-[0.01em]"
        >
          {label}
        </label>
      )}
      <textarea
        id={inputId}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={`w-full rounded-lg bg-[#0B1020]/90 backdrop-blur-md border px-3.5 py-2.5 text-sm text-[#FFFFFF] placeholder:text-[#A1A1AA]/70 transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF]/80 ${
          error ? 'border-red-500/70' : 'border-white/10 hover:border-white/20'
        } ${className}`}
        {...props}
      />
      {error ? (
        <p id={feedbackId} role="alert" className="text-xs text-red-400">
          {error}
        </p>
      ) : hint ? (
        <p id={feedbackId} className="text-xs text-[#A1A1AA]">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label: string;
  error?: string;
  hint?: string;
  children: ReactNode;
}

export function Select({
  label,
  error,
  hint,
  id,
  className = '',
  children,
  'aria-describedby': ariaDescribedBy,
  ...props
}: SelectProps) {
  const generatedId = useId();
  const selectId = id || generatedId;
  const feedbackId = `${selectId}-feedback`;
  const describedBy = [ariaDescribedBy, error || hint ? feedbackId : undefined]
    .filter(Boolean)
    .join(' ') || undefined;

  return (
    <div className="space-y-1.5">
      <label
        htmlFor={selectId}
        className="block text-sm font-medium text-[#FFFFFF] tracking-[0.01em]"
      >
        {label}
      </label>
      <select
        id={selectId}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={`w-full min-h-[42px] rounded-lg bg-[#0B1020]/90 backdrop-blur-md border px-3.5 py-2 text-sm text-[#FFFFFF] transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F8CFF]/80 ${
          error ? 'border-red-500/70' : 'border-white/10 hover:border-white/20'
        } ${className}`}
        {...props}
      >
        {children}
      </select>
      {error ? (
        <p id={feedbackId} role="alert" className="text-xs text-red-400">
          {error}
        </p>
      ) : hint ? (
        <p id={feedbackId} className="text-xs text-[#A1A1AA]">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
