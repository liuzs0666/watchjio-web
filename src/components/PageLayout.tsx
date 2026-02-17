import type { ReactNode } from "react";

interface PageLayoutProps {
  title: string;
  subtitle: string;
  topRight?: ReactNode;
  children: ReactNode;
}

export function PageLayout({ title, subtitle, topRight, children }: PageLayoutProps) {
  return (
    <main className="screen">
      <header className="hero">
        <div>
          <p className="eyebrow">WatchJio Controller</p>
          <h1 className="title">{title}</h1>
          <p className="subtitle">{subtitle}</p>
        </div>
        {topRight ? <div className="hero-top-right">{topRight}</div> : null}
      </header>
      {children}
    </main>
  );
}
