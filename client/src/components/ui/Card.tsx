import type { ReactNode } from 'react';

interface CardProps {
  children: ReactNode;
  className?: string;
}

export function Card({ children, className = '' }: CardProps) {
  return (
    <div
      className={`glass-surface rounded-xl p-5 sm:p-6 ${className}`}
    >
      {children}
    </div>
  );
}
