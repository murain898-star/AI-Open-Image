import React from 'react';
import { Home, Settings, User, Wand2, Video, Image as ImageIcon, KeyRound, Sparkles, Camera, Lock, Printer, SlidersHorizontal } from 'lucide-react';
import { auth } from '../lib/firebase';

interface NavigationRailProps {
  currentView: string;
  setCurrentView: (view: string) => void;
  isLicensed?: boolean;
}

export function NavigationRail({ currentView, setCurrentView, isLicensed = false }: NavigationRailProps) {
  const currentUser = auth?.currentUser;
  const navItems = [
    { id: 'home', icon: Home, label: 'Home', requiresLicense: false },
    { id: 'studio', icon: Camera, label: 'Studio', requiresLicense: true },
    { id: 'create', icon: Wand2, label: 'Create', requiresLicense: true },
    { id: 'video', icon: Video, label: 'Video', requiresLicense: true },
    { id: 'upscale', icon: Sparkles, label: 'Upscale', requiresLicense: true },
    { id: 'color-studio', icon: SlidersHorizontal, label: 'Color Raw', requiresLicense: false },
    { id: 'print-orders', icon: Printer, label: 'Print Orders', requiresLicense: false },
    { id: 'license', icon: KeyRound, label: 'License', requiresLicense: false },
    { id: 'settings', icon: Settings, label: 'Settings', requiresLicense: false },
  ];

  return (
    <div className="w-20 h-full bg-white dark:bg-gray-800 border-r border-gray-200 dark:border-gray-700 flex flex-col items-center py-6 justify-between z-20 shrink-0 transition-colors">
      <div className="space-y-8 w-full flex flex-col items-center">
        <div className="w-10 h-10 bg-gradient-to-br from-indigo-500 to-purple-600 rounded-xl flex items-center justify-center shadow-lg shadow-indigo-200 dark:shadow-none mb-4">
          <ImageIcon className="w-5 h-5 text-white" />
        </div>
        
        <div className="flex flex-col gap-4 w-full px-3">
          {navItems.map(item => {
            const Icon = item.icon;
            const isActive = currentView === item.id;
            const isLocked = item.requiresLicense && !isLicensed;

            return (
              <button
                key={item.id}
                onClick={() => {
                  if (isLocked) {
                    setCurrentView('license');
                  } else {
                    setCurrentView(item.id);
                  }
                }}
                className={`relative flex flex-col items-center justify-center p-3 rounded-xl transition-colors ${
                  isActive
                    ? 'bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400'
                    : isLocked
                      ? 'text-gray-400 dark:text-gray-500 hover:bg-gray-50 dark:hover:bg-gray-700/30'
                      : 'text-gray-500 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-700/50 hover:text-gray-900 dark:hover:text-white'
                }`}
                title={
                  isLocked
                    ? `${item.label} (License Required)`
                    : item.id === 'print-orders'
                      ? `${item.label} (Coming Soon)`
                      : item.label
                }
              >
                <div className="relative">
                  <Icon className="w-6 h-6" />
                  {isLocked && (
                    <span className="absolute -top-1 -right-1 bg-amber-500 text-white rounded-full p-0.5 shadow-xs">
                      <Lock className="w-2.5 h-2.5" />
                    </span>
                  )}
                  {item.id === 'print-orders' && (
                    <span className="absolute -top-1.5 -right-2.5 bg-amber-500 text-white text-[8px] font-extrabold uppercase px-1 py-px rounded shadow-xs">
                      Soon
                    </span>
                  )}
                </div>
                <span className="text-[10px] font-medium mt-1">{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="w-full px-3">
        <button
          onClick={() => setCurrentView('profile')}
          className={`flex flex-col items-center justify-center p-3 rounded-xl transition-colors w-full ${
            currentView === 'profile' ? 'bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400' : 'text-gray-500 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-700/50 hover:text-gray-900 dark:hover:text-white'
          }`}
          title="Profile"
        >
          <div className="w-8 h-8 rounded-full bg-indigo-100 dark:bg-indigo-900/50 border border-indigo-200 dark:border-indigo-800 flex items-center justify-center overflow-hidden">
            {currentUser?.photoURL ? (
              <img src={currentUser.photoURL} alt="Profile" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
            ) : (
              <User className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            )}
          </div>
          <span className="text-[10px] font-medium mt-1">Profile</span>
        </button>
      </div>
    </div>
  );
}
