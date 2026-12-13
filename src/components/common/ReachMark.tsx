import React, { useId } from 'react';

// The Reach logo mark. REACH_MARK_VARIANT picks the one in use.
// Moamen chose 'pin' (Route Pin) on 2026-12-13; with animated=true it is the loading animation:
// the route draws from stop to stop while a dot travels along it.
// Other proposals, kept for reference:
//  - 'route': the letter R drawn as one route line, from a start point to a stop
//  - 'pin':   a map pin holding a three-stop route
//  - 'arcs':  a rep's point with coverage waves spreading out
// mono=true draws it in one colour (currentColor), for use on a coloured tile.

export type ReachMarkVariant = 'route' | 'pin' | 'arcs';
export const REACH_MARK_VARIANT: ReachMarkVariant = 'pin';

interface ReachMarkProps {
    size?: number;
    variant?: ReachMarkVariant;
    mono?: boolean;
    className?: string;
    title?: string;
    /** Loading animation (pin only): the route draws stop to stop with a moving dot. */
    animated?: boolean;
}

const ReachMark: React.FC<ReachMarkProps> = ({ size = 32, variant = REACH_MARK_VARIANT, mono = false, className = '', title, animated = false }) => {
    const gid = `reach-g-${useId().replace(/:/g, '')}`;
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
                <g className={animated ? 'reach-pin-anim' : undefined}>
                    <path className="reach-pin-body" d="M32 4C20.4 4 11 13.4 11 25c0 15.5 21 35 21 35s21-19.5 21-35C53 13.4 43.6 4 32 4z" fill={paint} />
                    {animated && (
                        <polyline points="21,31 30,19 43,27" stroke="#0b1020" strokeOpacity="0.28" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round" />
                    )}
                    <polyline className="reach-pin-route" pathLength={100} points="21,31 30,19 43,27" stroke="#0b1020" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round" />
                    <circle cx="21" cy="31" r="3.8" fill="#ffffff" />
                    <circle className="reach-pin-stop2" cx="30" cy="19" r="3.8" fill="#ffffff" />
                    <circle className="reach-pin-stop3" cx="43" cy="27" r="3.8" fill="#ffffff" />
                    {animated && (
                        <circle r="3" fill="#2fe0c4" stroke="#0b1020" strokeWidth="1.4">
                            <animateMotion
                                dur="2.4s"
                                repeatCount="indefinite"
                                path="M21 31 L30 19 L43 27"
                                keyPoints="0;0;0.5;0.5;1;1"
                                keyTimes="0;0.1;0.4;0.55;0.85;1"
                                calcMode="linear"
                            />
                        </circle>
                    )}
                </g>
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
