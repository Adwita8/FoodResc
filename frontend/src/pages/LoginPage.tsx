import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuthStore } from '../store/authStore';
import { HeartHandshake, ShieldAlert } from 'lucide-react';
import api from '../services/api';
import {
  GOOGLE_CLIENT_ID,
  isGoogleClientConfigured,
  loadGoogleIdentityScript,
} from '../utils/googleAuth';

export const LoginPage: React.FC = () => {
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const googleBtnRef = useRef<HTMLDivElement>(null);
  const isConfigured = isGoogleClientConfigured();

  const { setAuth, isAuthenticated, user } = useAuthStore();
  const navigate = useNavigate();

  const navigateByRole = (role: string) => {
    switch (role) {
      case 'ADMIN': navigate('/admin'); break;
      case 'DONOR': navigate('/donor'); break;
      case 'NGO': navigate('/ngo'); break;
      case 'VOLUNTEER': navigate('/volunteer'); break;
      case 'BENEFICIARY': navigate('/beneficiary'); break;
      default: navigate('/'); break;
    }
  };

  useEffect(() => {
    if (isAuthenticated && user) {
      navigateByRole(user.role);
    }
  }, [isAuthenticated, user]);

  const handleGoogleResponse = async (response: { credential?: string }) => {
    if (!response.credential) {
      setError('Google did not return a valid credential. Please try again.');
      return;
    }

    setError(null);
    setIsLoading(true);

    try {
      const res = await api.post('/auth/google', {
        credential: response.credential,
      });

      const { user: loggedInUser, accessToken } = res.data.data;
      setAuth(loggedInUser, accessToken);
      navigateByRole(loggedInUser.role);
    } catch (err: any) {
      const errorCode = err.errorCode || err.response?.data?.errorCode;
      if (errorCode === 'ROLE_REQUIRED') {
        navigate('/register?google_pending=true');
      } else {
        setError(err.message || err.response?.data?.message || 'Google sign-in failed. Please try again.');
      }
    } finally {
      setIsLoading(false);
    }
  };

  const callbackRef = useRef(handleGoogleResponse);
  callbackRef.current = handleGoogleResponse;

  useEffect(() => {
    if (!isConfigured) return;

    let cancelled = false;
    loadGoogleIdentityScript()
      .then(() => {
        if (cancelled || !window.google || !googleBtnRef.current) return;
        googleBtnRef.current.innerHTML = '';
        window.google.accounts.id.initialize({
          client_id: GOOGLE_CLIENT_ID,
          callback: (resp: { credential?: string }) => callbackRef.current(resp),
          auto_select: false,
          cancel_on_tap_outside: true,
        });
        window.google.accounts.id.renderButton(googleBtnRef.current, {
          theme: 'filled_black',
          size: 'large',
          shape: 'pill',
          width: 350,
          text: 'signin_with',
          logo_alignment: 'center',
        });
      })
      .catch(() => {
        if (!cancelled) {
          setError('Unable to load Google Sign-In. Please check your internet connection.');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isConfigured]);

  return (
    <div className="min-h-screen bg-[#072B2B] flex flex-col justify-center items-center px-4 py-12 relative overflow-hidden text-slate-100">
      {/* Background ambient lighting */}
      <div className="absolute top-1/4 left-1/3 w-80 h-80 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />

      <div className="w-full max-w-md z-10 space-y-6">
        {/* Brand Header */}
        <div className="text-center space-y-2">
          <Link to="/" className="inline-flex items-center gap-2 mb-2">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-primary-600 to-emerald-400 flex items-center justify-center text-white shadow-lg shadow-emerald-500/30">
              <HeartHandshake className="w-6 h-6" />
            </div>
          </Link>
          <h2 className="text-2xl font-bold text-white tracking-tight">Sign In to FoodRescue</h2>
          <p className="text-xs text-slate-300">Access your role-specific dashboard and actions</p>
        </div>

        {/* Card */}
        <div className="bg-[#0A3333]/90 border border-emerald-500/30 rounded-3xl p-6 sm:p-8 shadow-2xl backdrop-blur-xl">
          {error && (
            <div className="mb-5 p-3 rounded-xl bg-rose-950/60 border border-rose-800 text-rose-300 text-xs flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 flex-shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {!isConfigured ? (
            <div className="p-4 rounded-xl bg-amber-950/50 border border-amber-700/60 text-amber-200 text-xs space-y-2">
              <p className="font-semibold text-amber-300">Google OAuth Client ID is not configured</p>
              <p>
                Set a valid Google OAuth Web Client ID in{' '}
                <code className="text-amber-100 bg-black/30 px-1 rounded">frontend/.env</code> (
                <code className="text-amber-100 bg-black/30 px-1 rounded">VITE_GOOGLE_CLIENT_ID</code>) and{' '}
                <code className="text-amber-100 bg-black/30 px-1 rounded">backend/.env</code> (
                <code className="text-amber-100 bg-black/30 px-1 rounded">GOOGLE_CLIENT_ID</code>), then restart both servers.
              </p>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-4">
              <p className="text-sm text-slate-300 text-center">
                Sign in with your Google account to continue
              </p>

              {/* Google Sign-In Button */}
              <div ref={googleBtnRef} className="flex justify-center" />

              {isLoading && (
                <p className="text-xs text-emerald-300 animate-pulse">Signing you in…</p>
              )}
            </div>
          )}
        </div>

        {/* Footer link */}
        <p className="text-center text-xs text-slate-400">
          Don't have an account yet?{' '}
          <Link to="/register" className="text-emerald-300 font-semibold hover:underline">
            Register here
          </Link>
        </p>
      </div>
    </div>
  );
};
