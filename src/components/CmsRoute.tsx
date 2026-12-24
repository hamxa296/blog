import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

interface CmsRouteProps {
  children: React.ReactElement;
  allowedRoles?: ('admin' | 'editor' | 'moderator' | 'author' | 'user')[];
}

export const CmsRoute: React.FC<CmsRouteProps> = ({ 
  children, 
  allowedRoles = ['admin', 'editor', 'moderator', 'author'] 
}) => {
  const { user, loading, role } = useAuth();
  const location = useLocation();

  if (loading) {
    return null;
  }

  if (!user) {
    const isEditorPath = location.pathname.startsWith('/editor');
    const loginBase = isEditorPath ? '/editor/login' : '/login';
    return <Navigate to={`${loginBase}?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  }

  const hasAccess = role && allowedRoles.includes(role);

  // Editors have their own workspace instead of the CMS.
  if (!hasAccess && role === 'editor' && allowedRoles.includes('admin')) {
    return <Navigate to="/editor" replace />;
  }

  if (!hasAccess) {
    return (
      <main className="container mx-auto px-6 py-20 text-center text-white min-h-[calc(100vh-88px)] flex flex-col justify-center items-center">
        <div className="max-w-md w-full bg-black/40 p-8 rounded-3xl border border-red-500/30 backdrop-blur-md shadow-lg shadow-red-950/20">
          <div className="w-16 h-16 bg-red-500/10 text-red-500 rounded-full flex items-center justify-center mx-auto mb-6 border border-red-500/20">
            <svg className="w-8 h-8" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 15v2m0-6v2m0-5h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          </div>
          <h1 className="text-2xl font-bold mb-3 text-red-400">Access Denied</h1>
          <p className="text-white/70 mb-6 text-sm">
            You do not have the required permissions to access this CMS section. Your current role is <strong className="uppercase">{role}</strong>.
          </p>
          <a
            href="/"
            className="inline-block bg-[#1A3D63] border border-[#4A7FA7] hover:bg-[#4A7FA7] text-white px-6 py-2 rounded-full transition duration-300 font-semibold"
          >
            Go back Home
          </a>
        </div>
      </main>
    );
  }

  return children;
};
