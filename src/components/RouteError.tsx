import React, { useEffect } from 'react';
import { useRouteError } from 'react-router-dom';

/** Shown in place of a page that crashed, or that couldn't be downloaded. */
export const RouteError: React.FC = () => {
  const error = useRouteError();

  useEffect(() => {
    console.error('Page error:', error);
    document.title = 'Something went wrong | GIKI Chronicles';
  }, [error]);

  return (
    <main className="min-h-screen flex items-center justify-center px-6 py-20 bg-[#08080a] text-white">
      <div className="max-w-md w-full rounded-2xl border border-white/10 bg-white/5 p-8 text-center">
        <h1 className="text-2xl font-semibold mb-3">This page didn't load</h1>
        <p className="text-sm text-white/60 mb-6">
          Something went wrong on our side. Refreshing usually fixes it. If it keeps happening,
          let us know from the contact page.
        </p>
        <div className="flex flex-wrap justify-center gap-3">
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="rounded-full bg-white px-6 py-2.5 text-sm font-medium text-black hover:bg-white/85 transition-colors"
          >
            Refresh the page
          </button>
          {/* A full page load, so nothing from the crashed page is kept. */}
          <a
            href="/"
            className="rounded-full border border-white/20 px-6 py-2.5 text-sm font-medium hover:border-white/50 transition-colors"
          >
            Go to the home page
          </a>
        </div>
      </div>
    </main>
  );
};
