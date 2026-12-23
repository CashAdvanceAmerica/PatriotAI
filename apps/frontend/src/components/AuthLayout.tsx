import type { ReactNode } from 'react';

export function AuthLayout({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
}): JSX.Element {
  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-b from-navy-900 to-navy-950 px-4 py-12">
      <div className="w-full max-w-md">
        <div className="mb-8 flex items-center justify-center gap-2">
          <img src="/logo-icon.svg" alt="" width={44} height={44} className="h-11 w-11 rounded-xl" />
          <span className="text-xl font-semibold tracking-tight text-white">
            Cash Advance <span className="text-gold-500">America</span>
          </span>
        </div>
        <div className="rounded-lg border-t-4 border-gold-500 bg-white p-8 shadow-xl">
          <h1 className="text-xl font-semibold text-ink-900">{title}</h1>
          {subtitle && <p className="mt-1 text-sm text-ink-500">{subtitle}</p>}
          <div className="mt-6">{children}</div>
        </div>
      </div>
    </div>
  );
}
