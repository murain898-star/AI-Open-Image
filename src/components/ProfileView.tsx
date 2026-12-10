import React, { useState, useEffect } from 'react';
import { User, Mail, Clock, Edit2, Check, X, LogOut, Loader2, Image as ImageIcon, Sparkles, KeyRound, ShieldCheck, Lock, XCircle } from 'lucide-react';
import { AppState } from '../types';
import { auth } from '../lib/firebase';
import { signOut } from 'firebase/auth';
import { LicenseInfo, getLicenseRemainingLabel } from '../lib/licenseUtils';

interface ProfileViewProps {
  state: AppState;
  setState: React.Dispatch<React.SetStateAction<AppState>>;
  activeUser?: { email: string | null; displayName?: string | null; photoURL?: string | null } | null;
  license?: LicenseInfo | null;
  onNavigateToLicense?: () => void;
  onCancelSubscription?: () => Promise<{ cancelled: boolean; error?: string }> | void;
}

export function ProfileView({ state, setState, activeUser, license, onNavigateToLicense, onCancelSubscription }: ProfileViewProps) {
  const currentUser = activeUser || auth?.currentUser;
  const [isEditing, setIsEditing] = useState(false);
  const [name, setName] = useState(currentUser?.displayName || 'Fashion Creator');
  const [email, setEmail] = useState(currentUser?.email || 'user@example.com');
  const [loading, setLoading] = useState(false);
  const [createdAt, setCreatedAt] = useState('');
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  useEffect(() => {
    setName(currentUser?.displayName || 'Fashion Creator');
    setEmail(currentUser?.email || 'user@example.com');
  }, [currentUser]);

  useEffect(() => {
    const date = new Date();
    setCreatedAt(date.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }));
  }, []);

  const handleSave = async () => {
    setLoading(true);
    if (auth?.currentUser) {
      try {
        const { updateProfile } = await import('firebase/auth');
        await updateProfile(auth.currentUser, { displayName: name });
      } catch (error) {
        console.error("Error updating profile:", error);
      }
    }
    setIsEditing(false);
    setLoading(false);
  };

  const handleSignOut = async () => {
    try {
      localStorage.removeItem('fashion_ai_local_user');
    } catch (e) {}
    if (auth) {
      try {
        await signOut(auth);
      } catch (error) {
        console.error("Error signing out:", error);
      }
    }
    window.location.reload();
  };

  return (
    <div className="flex-1 bg-gray-50 dark:bg-gray-900 overflow-y-auto p-8 transition-colors">
      <div className="max-w-3xl mx-auto">
        <div className="flex items-center justify-between mb-8">
          <h1 className="text-3xl font-bold text-gray-900 dark:text-white transition-colors">User Profile</h1>
          <button 
            onClick={handleSignOut}
            className="flex items-center gap-2 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 px-4 py-2 rounded-xl font-medium transition-colors"
          >
            <LogOut className="w-4 h-4" /> Sign Out
          </button>
        </div>
        
        <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700 overflow-hidden transition-colors">
          <div className="bg-indigo-600 h-32 relative">
            <div className="absolute -bottom-12 left-8 w-24 h-24 bg-white dark:bg-gray-800 rounded-full p-1 shadow-md transition-colors">
              <div className="w-full h-full bg-indigo-100 dark:bg-indigo-900/50 rounded-full flex items-center justify-center overflow-hidden transition-colors">
                {currentUser?.photoURL ? (
                  <img src={currentUser.photoURL} alt={name} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                ) : (
                  <User className="w-10 h-10 text-indigo-600 dark:text-indigo-400" />
                )}
              </div>
            </div>
          </div>
          
          <div className="pt-16 pb-8 px-8">
            <div className="flex items-start justify-between">
              <div>
                {isEditing ? (
                  <div className="flex items-center gap-2 mb-2">
                    <input 
                      type="text" 
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="text-2xl font-bold text-gray-900 dark:text-white border-b-2 border-indigo-600 outline-none bg-transparent px-1 py-0.5 transition-colors"
                      autoFocus
                    />
                    <button onClick={handleSave} disabled={loading} className="p-1.5 bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400 rounded-lg hover:bg-green-200 dark:hover:bg-green-900/50 transition-colors">
                      {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                    </button>
                    <button onClick={() => setIsEditing(false)} disabled={loading} className="p-1.5 bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors">
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-3 mb-1">
                    <h2 className="text-2xl font-bold text-gray-900 dark:text-white transition-colors">{name}</h2>
                    <button onClick={() => setIsEditing(true)} className="p-1.5 text-gray-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 rounded-lg transition-colors">
                      <Edit2 className="w-4 h-4" />
                    </button>
                  </div>
                )}
                <p className="text-gray-500 dark:text-gray-400 flex items-center gap-2 transition-colors">
                  <Mail className="w-4 h-4" /> {email}
                </p>
              </div>
            </div>
            
            <div className="mt-8 flex flex-wrap items-center gap-4">
              <div className="bg-gray-50 dark:bg-gray-700/50 rounded-xl p-4 border border-gray-100 dark:border-gray-700 flex items-center gap-2 text-gray-500 dark:text-gray-400 transition-colors">
                <Clock className="w-4 h-4" />
                <span className="text-sm font-medium">Member Since: {createdAt || 'Loading...'}</span>
              </div>

              {/* License Status Details & Cancel Control */}
              <div className="bg-gray-50 dark:bg-gray-700/50 rounded-xl p-4 border border-gray-100 dark:border-gray-700 flex flex-col gap-2 transition-colors flex-1 min-w-[260px]">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  {license ? (
                    <div className="flex items-center gap-2.5">
                      <div className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse shrink-0"></div>
                      <div>
                        <div className="flex items-center gap-1.5">
                          <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                          <span className="text-sm font-semibold text-gray-800 dark:text-gray-200">
                            {license.title}
                          </span>
                        </div>
                        <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">
                          Key: <span className="font-mono">{license.key}</span> · {getLicenseRemainingLabel(license)}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <div className="w-2.5 h-2.5 rounded-full bg-amber-500"></div>
                      <Lock className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                      <span className="text-sm font-semibold text-gray-800 dark:text-gray-200">
                        No License Active (Locked)
                      </span>
                    </div>
                  )}

                  <div className="flex items-center gap-2">
                    {onNavigateToLicense && (
                      <button
                        type="button"
                        onClick={onNavigateToLicense}
                        className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1 cursor-pointer"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        {license ? 'Manage' : 'Activate'}
                      </button>
                    )}

                    {license && onCancelSubscription && !confirmCancel && (
                      <button
                        type="button"
                        onClick={() => {
                          setCancelError(null);
                          setConfirmCancel(true);
                        }}
                        className="text-xs font-bold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 px-2.5 py-1 rounded-lg border border-red-200 dark:border-red-800/60 flex items-center gap-1 cursor-pointer transition-colors"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        {license.type === 'trial' ? 'Cancel Trial' : 'Cancel Subscription'}
                      </button>
                    )}
                  </div>
                </div>

                {license && confirmCancel && onCancelSubscription && (
                  <div className="mt-1 pt-2.5 border-t border-gray-200 dark:border-gray-600 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-red-700 dark:text-red-300 font-medium">
                      Confirm cancel? App turant lock ho jayega.
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isCancelling}
                        onClick={() => setConfirmCancel(false)}
                        className="px-2.5 py-1 rounded-lg bg-gray-200 dark:bg-gray-600 text-gray-800 dark:text-gray-100 font-semibold cursor-pointer"
                      >
                        Keep Active
                      </button>
                      <button
                        type="button"
                        disabled={isCancelling}
                        onClick={async () => {
                          setIsCancelling(true);
                          setCancelError(null);
                          try {
                            const res = await onCancelSubscription();
                            if (res && res.cancelled === false) {
                              setCancelError(res.error || 'Cancel nahi ho paya.');
                            } else {
                              setConfirmCancel(false);
                            }
                          } finally {
                            setIsCancelling(false);
                          }
                        }}
                        className="px-3 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white font-bold cursor-pointer disabled:opacity-60"
                      >
                        {isCancelling ? 'Cancelling...' : 'Confirm Cancel'}
                      </button>
                    </div>
                  </div>
                )}

                {cancelError && (
                  <p className="text-[11px] text-red-600 dark:text-red-400 font-medium">{cancelError}</p>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Branding Section */}
        <div className="mt-16 mb-8 flex flex-col items-center justify-center opacity-70 hover:opacity-100 transition-opacity duration-300">
          <div className="relative w-16 h-16 bg-gradient-to-br from-indigo-500 to-purple-600 rounded-2xl flex items-center justify-center shadow-xl shadow-indigo-200/50 dark:shadow-none mb-4 transform hover:scale-105 transition-transform">
            <ImageIcon className="w-8 h-8 text-white" />
            <div className="absolute -top-1 -right-1 bg-white dark:bg-gray-800 rounded-full p-1 shadow-sm">
              <Sparkles className="w-3 h-3 text-amber-500" />
            </div>
          </div>
          <h3 className="text-2xl font-black bg-clip-text text-transparent bg-gradient-to-r from-indigo-600 to-purple-600 dark:from-indigo-400 dark:to-purple-400 tracking-tight">
            AI OPEN IMAGE
          </h3>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1 font-medium tracking-wide">
            Next-Gen AI Generation
          </p>
        </div>
      </div>
    </div>
  );
}
