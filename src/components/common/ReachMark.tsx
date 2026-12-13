import React, { useId } from 'react';

// The Reach logo mark. REACH_MARK_VARIANT picks the one in use.
//  - 'ribbon': the glossy ribbon R, same style as the AlgoraX mark (chosen 2026-12-13; public/brand/reach-logo.webp)
// Earlier flat proposals, kept for reference:
//  - 'route': the letter R drawn as one route line, from a start point to a stop
//  - 'pin':   a map pin holding a three-stop route
//  - 'arcs':  a rep's point with coverage waves spreading out
// mono=true draws it in one colour (currentColor), for use on a coloured tile.

export type ReachMarkVariant = 'ribbon' | 'route' | 'pin' | 'arcs';
export const REACH_MARK_VARIANT: ReachMarkVariant = 'ribbon';
export const REACH_LOGO_SRC = '/brand/reach-logo.webp';

interface ReachMarkProps {
    size?: number;
    variant?: ReachMarkVariant;
    mono?: boolean;
    className?: string;
    title?: string;
}

const ReachMark: React.FC<ReachMarkProps> = ({ size = 32, variant = REACH_MARK_VARIANT, mono = false, className = '', title }) => {
    const gid = `reach-g-${useId().replace(/:/g, '')}`;
    if (variant === 'ribbon') {
        return (
            <img
                src={REACH_LOGO_SRC}
                alt={title || ''}
                aria-hidden={title ? undefined : true}
                width={size}
                height={size}
                className={`object-contain ${className}`}
                style={{ width: size, height: size }}
            />
        );
    }
    const paint = mono ? 'currentColor' : `url(#${gid})`;
    const hole = mono ? 'transparent' : '#0b1020';
    const accent = mono ? 'currentColor' : '#2fe0c4';
    return (
        <svg
            width={size}
            height={size}
            viewBox="0 0 64 64"
            fill="none"
            className={className}
            role={title ? 'img' : undefined}
            aria-label={title}
            aria-hidden={title ? undefined : true}
        >
            {!mono && (
                <defs>
                    <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
                        <stop offset="0" stopColor="#22d3ee" />
                        <stop offset="0.55" stopColor="#7c5cff" />
                        <stop offset="1" stopColor="#a594ff" />
                    </linearGradient>
                </defs>
            )}
            {variant === 'route' && (
                <>
                    <path d="M18 52 V12 H33 a11 11 0 0 1 0 22 H18 M31 34 L44 50" stroke={paint} strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
                    <circle cx="18" cy="52" r="5.5" fill={hole} stroke={paint} strokeWidth="3.5" />
                    <circle cx="46" cy="52" r="6" fill={accent} />
                </>
            )}
            {variant === 'pin' && (
                <>
                    <path d="M32 4C20.4 4 11 13.4 11 25c0 15.5 21 35 21 35s21-19.5 21-35C53 13.4 43.6 4 32 4z" fill={paint} />
                    <polyline points="21,31 30,19 43,27" stroke={mono ? '#0b1020' : '#0b1020'} strokeOpacity={mono ? 0.35 : 1} strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round" />
                    <circle cx="21" cy="31" r="3.8" fill="#ffffff" />
                    <circle cx="30" cy="19" r="3.8" fill="#ffffff" />
                    <circle cx="43" cy="27" r="3.8" fill="#ffffff" />
                </>
            )}
            {variant === 'arcs' && (
                <>
                    <path d="M14 36 A14 14 0 0 1 28 50" stroke={paint} strokeWidth="6" strokeLinecap="round" />
                    <path d="M14 24 A26 26 0 0 1 40 50" stroke={paint} strokeWidth="6" strokeLinecap="round" opacity="0.85" />
                    <path d="M14 12 A38 38 0 0 1 52 50" stroke={paint} strokeWidth="6" strokeLinecap="round" opacity="0.7" />
                    <circle cx="14" cy="50" r="6.5" fill={mono ? 'currentColor' : '#22d3ee'} />
                    <circle cx="40.9" cy="23.1" r="5" fill={accent} />
                </>
            )}
        </svg>
    );
};

export default ReachMark;
