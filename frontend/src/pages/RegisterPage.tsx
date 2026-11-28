import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuthStore } from '../store/authStore';
import { Input } from '../components/ui/Input';
import { HeartHandshake, ShieldAlert, Utensils, Building2, Truck, Users } from 'lucide-react';
import api from '../services/api';
import {
  GOOGLE_CLIENT_ID,
  isGoogleClientConfigured,
  loadGoogleIdentityScript,
} from '../utils/googleAuth';

export const RegisterPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const initialRole = searchParams.get('role') || 'DONOR';
  const googlePending = searchParams.get('google_pending') === 'true';

  const [role, setRole] = useState<'DONOR' | 'NGO' | 'VOLUNTEER' | 'BENEFICIARY'>(
    ['DONOR', 'NGO', 'VOLUNTEER', 'BENEFICIARY'].includes(initialRole)
      ? (initialRole as any)
      : 'DONOR'
  );

  const [businessOrOrgName, setBusinessOrOrgName] = useState('');
  const [city, setCity] = useState('');

  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const googleBtnRef = useRef<HTMLDivElement>(null);
  const isConfigured = isGoogleClientConfigured();

  const { setAuth } = useAuthStore();
  const navigate = useNavigate();

  const navigateByRole = (userRole: string) => {
    switch (userRole) {
      case 'DONOR': navigate('/donor'); break;
      case 'NGO': navigate('/ngo'); break;
      case 'VOLUNTEER': navigate('/volunteer'); break;
      case 'BENEFICIARY': navigate('/beneficiary'); break;
      default: navigate('/'); break;
    }
  };

  const formStateRef = useRef({ role, businessOrOrgName, city });
  formStateRef.current = { role, businessOrOrgName, city };

  const handleGoogleResponse = async (response: { credential?: string }) => {
    if (!response.credential) {
      setError('Google did not return a valid credential. Please try again.');
      return;
    }

    setError(null);
    setIsLoading(true);

    const current = formStateRef.current;

    try {
      const payload: Record<string, unknown> = {
        credential: response.credential,
        role: current.role,
        address: { city: current.city || undefined, country: 'India' },
      };

      if (current.role === 'DONOR') {
        payload.businessName = current.businessOrOrgName || undefined;
        payload.donorType = 'RESTAURANT';
      } else if (current.role === 'NGO') {
        payload.organizationName = current.businessOrOrgName || undefined;
      }

      const res = await api.post('/auth/google', payload);
      const { user, accessToken } = res.data.data;
      setAuth(user, accessToken);
      navigateByRole(user.role);
    } catch (err: any) {
      setError(err.message || err.response?.data?.message || 'Registration failed. Please try again.');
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
          text: 'signup_with',
          logo_alignment: 'center',
        });
      })
      .catch(() => {
        if (!cancelled) {
          setError('Unable to load Google Sign-Up. Please check your internet connection.');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isConfigured]);

  return (
    <div className="min-h-screen bg-[#072B2B] flex flex-col justify-center items-center px-4 py-12 relative overflow-hidden text-slate-100">
      <div className="w-full max-w-lg z-10 space-y-6">
        <div className="text-center space-y-2">
          <Link to="/" className="inline-flex items-center gap-2 mb-2">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-primary-600 to-emerald-400 flex items-center justify-center text-white shadow-lg shadow-emerald-500/30">
              <HeartHandshake className="w-6 h-6" />
            </div>
          </Link>
          <h2 className="text-2xl font-bold text-white tracking-tight">Create an Account</h2>
          <p className="text-xs text-slate-300">
            {googlePending
              ? 'Select your role below and sign up with Google to finish creating your account'
              : 'Select your role, then sign up with Google'}
          </p>
        </div>

        {/* Role Selector Tabs */}
        <div className="grid grid-cols-4 gap-1.5 p-1.5 bg-[#052121] border border-emerald-700/40 rounded-2xl">
          <button
            type="button"
            onClick={() => setRole('DONOR')}
            className={`py-2 px-1 text-center rounded-xl text-xs font-semibold flex flex-col items-center gap-1 transition-all ${
              role === 'DONOR' ? 'bg-[#0D4F4F] text-emerald-300 border border-emerald-500/50 shadow-md' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Utensils className="w-4 h-4" />
            <span>Donor</span>
          </button>

          <button
            type="button"
            onClick={() => setRole('NGO')}
            className={`py-2 px-1 text-center rounded-xl text-xs font-semibold flex flex-col items-center gap-1 transition-all ${
              role === 'NGO' ? 'bg-[#0D4F4F] text-emerald-300 border border-emerald-500/50 shadow-md' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Building2 className="w-4 h-4" />
            <span>NGO</span>
          </button>

          <button
            type="button"
            onClick={() => setRole('VOLUNTEER')}
            className={`py-2 px-1 text-center rounded-xl text-xs font-semibold flex flex-col items-center gap-1 transition-all ${
              role === 'VOLUNTEER' ? 'bg-[#0D4F4F] text-emerald-300 border border-emerald-500/50 shadow-md' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Truck className="w-4 h-4" />
            <span>Volunteer</span>
          </button>

          <button
            type="button"
            onClick={() => setRole('BENEFICIARY')}
            className={`py-2 px-1 text-center rounded-xl text-xs font-semibold flex flex-col items-center gap-1 transition-all ${
              role === 'BENEFICIARY' ? 'bg-[#0D4F4F] text-emerald-300 border border-emerald-500/50 shadow-md' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Users className="w-4 h-4" />
            <span>Individual</span>
          </button>
        </div>

        {/* Form Container */}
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
            <div className="space-y-4">
              {(role === 'DONOR' || role === 'NGO') && (
                <Input
                  label={role === 'DONOR' ? 'Business / Restaurant Name' : 'Organization Name'}
                  type="text"
                  value={businessOrOrgName}
                  onChange={(e) => setBusinessOrOrgName(e.target.value)}
                  placeholder={role === 'DONOR' ? 'e.g. Royal Banquet Hall' : 'e.g. Hope Food Bank'}
                />
              )}

              <Input
                label="City / Region"
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="Enter your city"
              />

              <div className="pt-2 flex flex-col items-center gap-3">
                <p className="text-xs text-slate-400 text-center">
                  Sign up with your Google account to continue as{' '}
                  <span className="text-emerald-300 font-semibold">{role}</span>
                </p>

                {/* Google Sign-Up Button */}
                <div ref={googleBtnRef} className="flex justify-center" />

                {isLoading && (
                  <p className="text-xs text-emerald-300 animate-pulse">Creating your account…</p>
                )}
              </div>
            </div>
          )}
        </div>

        <p className="text-center text-xs text-slate-400">
          Already registered?{' '}
          <Link to="/login" className="text-emerald-300 font-semibold hover:underline">
            Sign in here
          </Link>
        </p>
      </div>
    </div>
  );
};
