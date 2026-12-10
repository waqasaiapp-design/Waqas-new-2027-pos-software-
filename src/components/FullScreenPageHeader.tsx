import React, { useState, useEffect } from 'react';
import {
  ArrowLeft,
  Maximize2,
  Minimize2,
  Store,
  Calendar,
  Home,
  Check,
} from 'lucide-react';

interface FullScreenPageHeaderProps {
  title: string;
  urduTitle?: string;
  subtitle?: string;
  icon: React.ReactNode;
  storeName?: string;
  onBack?: () => void;
  onBackToHome?: () => void;
  actions?: React.ReactNode;
  badge?: string;
  badgeColor?: string;
  accentColor?: string;
  variant?: 'dark' | 'whiteGold';
}

export const FullScreenPageHeader: React.FC<FullScreenPageHeaderProps> = ({
  title,
  urduTitle,
  subtitle,
  icon,
  storeName = 'WAQAS MART',
  onBack,
  onBackToHome,
  actions,
  badge,
  badgeColor = 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
  variant = 'dark',
}) => {
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  const toggleFullscreen = () => {
    try {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen().catch(() => {});
      } else {
        if (document.exitFullscreen) {
          document.exitFullscreen().catch(() => {});
        }
      }
    } catch {}
  };

  const handleBackAction = () => {
    if (onBack) onBack();
    else if (onBackToHome) onBackToHome();
  };

  const isLightGold = variant === 'whiteGold';

  return (
    <header
      className={
        isLightGold
          ? 'w-full bg-white text-slate-900 px-3 sm:px-5 lg:px-6 py-3 flex flex-wrap items-center justify-between gap-2.5 border-b-2 border-amber-400/70 shadow-sm shrink-0 select-none z-20'
          : 'w-full bg-slate-900 text-white px-3 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 shadow-md shrink-0 select-none z-20'
      }
    >
      {/* Left: Working Back + Optional Home control + Page Title */}
      <div className="flex items-center gap-2 sm:gap-3 min-w-0">
        <button
          type="button"
          onClick={handleBackAction}
          data-testid="page-header-back-btn"
          className={
            isLightGold
              ? 'px-3 py-2 sm:px-3.5 rounded-xl bg-slate-100 hover:bg-rose-50 text-slate-800 hover:text-rose-700 border border-slate-300 hover:border-rose-300 text-xs lg:text-sm font-bold flex items-center gap-1.5 transition-all cursor-pointer shadow-xs active:scale-95 shrink-0'
              : 'px-2.5 py-1.5 sm:px-3 sm:py-1.5 rounded-xl bg-slate-800 hover:bg-red-950 text-slate-200 hover:text-red-200 border border-slate-700 hover:border-red-500/40 text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer shadow-sm active:scale-95 shrink-0'
          }
          title="Go Back / واپس جائیں"
        >
          <ArrowLeft className={`w-4 h-4 ${isLightGold ? 'text-amber-600' : 'text-amber-400'}`} />
          <span>Back</span>
          <span className={`hidden md:inline text-xs font-serif ${isLightGold ? 'text-slate-500' : 'text-slate-400'}`}>/ واپس</span>
        </button>

        {onBack && onBackToHome && (
          <button
            type="button"
            onClick={onBackToHome}
            data-testid="page-header-home-btn"
            className={
              isLightGold
                ? 'p-2 sm:px-3 rounded-xl bg-slate-100 hover:bg-amber-50 text-slate-800 hover:text-amber-800 border border-slate-300 hover:border-amber-400 text-xs lg:text-sm font-bold flex items-center gap-1.5 transition-all cursor-pointer shadow-xs active:scale-95 shrink-0'
                : 'p-1.5 sm:px-2.5 sm:py-1.5 rounded-xl bg-slate-800 hover:bg-emerald-950 text-slate-300 hover:text-emerald-200 border border-slate-700 hover:border-emerald-500/40 text-xs font-bold flex items-center gap-1 transition-all cursor-pointer shadow-sm active:scale-95 shrink-0'
            }
            title="Home Dashboard / ہوم پیج"
          >
            <Home className={`w-4 h-4 ${isLightGold ? 'text-amber-600' : 'text-emerald-400'}`} />
            <span className="hidden xl:inline">Home</span>
          </button>
        )}

        <span className={`${isLightGold ? 'text-slate-300' : 'text-slate-700'} hidden sm:inline`}>|</span>

        {/* Icon & Title */}
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className={
              isLightGold
                ? 'w-9 h-9 lg:w-10 lg:h-10 rounded-xl bg-gradient-to-br from-amber-400 to-amber-600 text-slate-950 flex items-center justify-center shrink-0 shadow-xs border border-amber-500/60'
                : 'w-8 h-8 rounded-xl bg-emerald-600/90 text-white flex items-center justify-center shrink-0 shadow-xs'
            }
          >
            {icon}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1
                className={
                  isLightGold
                    ? 'text-base sm:text-lg lg:text-xl font-black text-slate-900 tracking-tight truncate'
                    : 'text-sm sm:text-base font-black text-white tracking-tight truncate'
                }
              >
                {title}
              </h1>
              {urduTitle && (
                <span
                  className={`hidden lg:inline text-xs font-bold font-serif ${isLightGold ? 'text-amber-700' : 'text-amber-400'}`}
                  dir="rtl"
                >
                  ({urduTitle})
                </span>
              )}
              {badge && (
                <span
                  className={`px-2.5 py-0.5 rounded-md text-[11px] font-black tracking-wide border ${
                    isLightGold ? 'bg-amber-50 text-amber-800 border-amber-300' : badgeColor
                  } hidden sm:inline`}
                >
                  {badge}
                </span>
              )}
            </div>
            {subtitle && (
              <p
                className={`text-[11px] font-medium truncate hidden sm:block ${
                  isLightGold ? 'text-slate-500' : 'text-slate-400'
                }`}
              >
                {subtitle}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Right: Actions, Store Badge, and Fullscreen toggle */}
      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2.5 max-w-full">
        {actions && <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">{actions}</div>}

        {/* Store Name Badge */}
        <div
          className={
            isLightGold
              ? 'hidden xl:flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-300/80 text-xs text-slate-700'
              : 'hidden xl:flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-800/80 border border-slate-700/80 text-[11px] text-slate-300'
          }
        >
          <Store className={`w-3.5 h-3.5 ${isLightGold ? 'text-amber-600' : 'text-emerald-400'}`} />
          <span className={`font-extrabold ${isLightGold ? 'text-slate-900' : 'text-white'}`}>{storeName}</span>
        </div>

        {/* Browser Fullscreen Toggle Button */}
        <button
          type="button"
          onClick={toggleFullscreen}
          className={
            isLightGold
              ? 'px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 text-xs lg:text-sm font-bold flex items-center gap-1.5 transition-all cursor-pointer shadow-xs active:scale-95'
              : 'px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer shadow-sm active:scale-95'
          }
          title={isFullscreen ? 'Exit Browser Fullscreen' : 'Enter 100% Fullscreen Mode'}
        >
          {isFullscreen ? (
            <>
              <Minimize2 className={`w-4 h-4 ${isLightGold ? 'text-amber-600' : 'text-amber-400'}`} />
              <span className="hidden sm:inline">Normal View</span>
            </>
          ) : (
            <>
              <Maximize2 className={`w-4 h-4 ${isLightGold ? 'text-amber-600' : 'text-emerald-400'}`} />
              <span className="hidden sm:inline">Fullscreen</span>
            </>
          )}
        </button>
      </div>
    </header>
  );
};
