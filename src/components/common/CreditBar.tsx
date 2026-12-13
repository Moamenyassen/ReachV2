import React from 'react';
import AlgoraXMark from './AlgoraXMark';
import ReachMark from './ReachMark';

// Bottom-right credit pill on the home screen: AlgoraX (links to algorax.org) | Reach | version.
// Same layout as the credit row in Glowy Shop.

declare const __APP_VERSION__: string;
const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '';

interface CreditBarProps {
    isDarkMode?: boolean;
    className?: string;
}

const CreditBar: React.FC<CreditBarProps> = ({ isDarkMode = true, className = '' }) => {
    const divider = isDarkMode ? 'bg-white/15' : 'bg-slate-900/10';
    return (
        <div
            dir="ltr"
            className={`flex items-center gap-4 pl-4 pr-5 py-2.5 rounded-full border backdrop-blur-xl shadow-xl ${isDarkMode
                ? 'bg-slate-900/60 border-white/10 shadow-black/30'
                : 'bg-white/75 border-white shadow-slate-900/10'} ${className}`}
        >
            <AlgoraXMark size={30} showByline isDarkMode={isDarkMode} />
            <span className={`w-px h-8 ${divider}`} aria-hidden="true" />
            <span className="flex items-center gap-2" aria-label="Reach">
                <span className="w-8 h-8 rounded-[9px] flex items-center justify-center text-white bg-gradient-to-br from-cyan-400 via-violet-500 to-violet-400 shadow-[0_2px_10px_rgba(124,92,255,0.45)]">
                    <ReachMark size={22} mono />
                </span>
                <span className={`algx text-[17px] ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>Reach</span>
            </span>
            {APP_VERSION && (
                <>
                    <span className={`w-px h-8 ${divider}`} aria-hidden="true" />
                    <span className={`text-sm font-semibold ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>v{APP_VERSION}</span>
                </>
            )}
        </div>
    );
};

export default CreditBar;
