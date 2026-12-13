import React from 'react';

// The AlgoraX logo, the same one used by the AlgoraX site and Glowy Shop:
// the ribbon "A" mark, the "AlgoraX" wordmark with a glowing animated X,
// and an optional "by Moamen Yassen" byline. The wordmark stays in Latin letters in both languages.
// Styles live in index.css (.algx-*).

export const ALGORAX_LOGO_SRC = '/brand/algorax-logo.webp';
export const ALGORAX_URL = 'https://algorax.org/';

interface AlgoraXMarkProps {
    /** Height of the mark in px; the wordmark scales with it. */
    size?: number;
    showByline?: boolean;
    isDarkMode?: boolean;
    className?: string;
    /** Open algorax.org in a new tab when clicked (default true). */
    link?: boolean;
}

const AlgoraXMark: React.FC<AlgoraXMarkProps> = ({
    size = 20,
    showByline = false,
    isDarkMode = true,
    className = '',
    link = true,
}) => {
    const cls = `algx ${isDarkMode ? 'text-white' : 'text-slate-800'} ${link ? 'hover:opacity-80 transition-opacity' : ''} ${className}`;
    const inner = (
        <>
        <img src={ALGORAX_LOGO_SRC} alt="" width={size} height={size} className="algx-logo" style={{ width: size, height: size }} />
        <span className="algx-txt" style={{ fontSize: Math.round(size * 0.78) }}>
            <span>Algora<span className="algx-x" aria-hidden="true">X</span></span>
            {showByline && <span className="algx-by">by Moamen Yassen</span>}
        </span>
        </>
    );
    return link ? (
        <a href={ALGORAX_URL} target="_blank" rel="noopener noreferrer" className={cls} dir="ltr" aria-label="AlgoraX (opens algorax.org)" title="algorax.org" onClick={e => e.stopPropagation()}>
            {inner}
        </a>
    ) : (
        <span className={cls} dir="ltr" aria-label="AlgoraX">{inner}</span>
    );
};

export default AlgoraXMark;
