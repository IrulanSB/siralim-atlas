import type { ReactNode } from 'react';

interface CardProps {
  /** Two-digit step number shown in the brass tile, e.g. "01". */
  step: string;
  eyebrow: string;
  title: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}

/** A numbered panel in the center editor. */
export function Card({ step, eyebrow, title, actions, children, className = '' }: CardProps) {
  return (
    <section className={`wb-card ${className}`.trim()}>
      <header className="wb-card-head">
        <span className="wb-step" aria-hidden="true">{step}</span>
        <div className="wb-card-heading">
          <div className="eyebrow">{eyebrow}</div>
          <h3 className="wb-card-title">{title}</h3>
        </div>
        {actions ? <div className="wb-card-actions">{actions}</div> : null}
      </header>
      {children}
    </section>
  );
}
