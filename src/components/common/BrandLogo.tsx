import React from 'react';
import AlgoraXMark, { ALGORAX_LOGO_SRC, ALGORAX_URL } from './AlgoraXMark';

interface BrandLogoProps {
    size?: 'sm' | 'md' | 'lg' | 'xl';
    showText?: boolean;
    animated?: boolean;
    className?: string;
    variant?: 'reach' | 'algorax';
    isDarkMode?: boolean;
    /** Make the AlgoraX logo open algorax.org (default true). */
    link?: boolean;
}

const BrandLogo: React.FC<BrandLogoProps> = ({
    size = 'md',
    showText = true,
    animated = false,
    className = '',
    variant = 'reach',
    isDarkMode = true, // Default to dark mode for backwards compatibility
    link = true
}) => {
    // Size mappings
    const dimensions = {
        sm: { w: 32, h: 32, text: 'text-xl', sub: 13 },
        md: { w: 48, h: 48, text: 'text-2xl', sub: 15 },
        lg: { w: 64, h: 64, text: 'text-4xl', sub: 18 },
        xl: { w: 120, h: 120, text: 'text-6xl', sub: 24 },
    };

    const { w, h, text, sub } = dimensions[size];

    // Text color classes based on mode
    const mainTextClass = isDarkMode
        ? 'text-transparent bg-clip-text bg-gradient-to-r from-white via-blue-100 to-indigo-200'
        : 'text-transparent bg-clip-text bg-gradient-to-r from-slate-800 via-slate-700 to-indigo-800';

    const subTextClass = isDarkMode
        ? 'text-cyan-500/80'
        : 'text-cyan-600';

    const isAlgoraxLink = variant === 'algorax' && link;
    const Wrapper: any = isAlgoraxLink ? 'a' : 'div';
    const wrapperProps = isAlgoraxLink
        ? { href: ALGORAX_URL, target: '_blank', rel: 'noopener noreferrer', title: 'algorax.org', dir: 'ltr', onClick: (e: React.MouseEvent) => e.stopPropagation() }
        : {};

    return (
        <Wrapper {...wrapperProps} className={`flex items-center gap-3 ${isAlgoraxLink ? 'cursor-pointer' : ''} ${className}`}>
            {/* Logo Icon */}
            <div className={`relative flex items-center justify-center ${animated ? 'animate-[float_6s_ease-in-out_infinite]' : ''}`}>
                {variant === 'algorax' ? (
                    <img
                        src={ALGORAX_LOGO_SRC}
                        alt="AlgoraX"
                        width={w}
                        height={h}
                        className="relative z-10 object-contain drop-shadow-[0_0_15px_rgba(124,92,255,0.55)]"
                        style={{ width: w, height: h }}
                    />
                ) : (
                <svg
                    width={w}
                    height={h}
                    viewBox="0 0 100 100"
                    fill="none"
                    xmlns="http://www.w3.org/2000/svg"
                    className="drop-shadow-[0_0_15px_rgba(139,92,246,0.5)]"
                >
                    <defs>
                        <linearGradient id="brandGradient" x1="0%" y1="0%" x2="100%" y2="100%">
                            <stop offset="0%" stopColor="#22d3ee" />
                            <stop offset="100%" stopColor="#8b5cf6" />
                        </linearGradient>
                    </defs>

                        <>
                            <circle cx="50" cy="50" r="12" stroke="url(#brandGradient)" strokeWidth="6" fill="none" />
                            <circle cx="20" cy="80" r="8" stroke="url(#brandGradient)" strokeWidth="4" fill="none" className={animated ? "animate-pulse" : ""} />
                            <circle cx="80" cy="80" r="8" stroke="url(#brandGradient)" strokeWidth="4" fill="none" className={animated ? "animate-pulse delay-75" : ""} />
                            <circle cx="50" cy="20" r="8" stroke="url(#brandGradient)" strokeWidth="4" fill="none" className={animated ? "animate-pulse delay-150" : ""} />
                            <path d="M50 38 V 28" stroke="url(#brandGradient)" strokeWidth="4" strokeLinecap="round" />
                            <path d="M41 59 L 26 74" stroke="url(#brandGradient)" strokeWidth="4" strokeLinecap="round" />
                            <path d="M59 59 L 74 74" stroke="url(#brandGradient)" strokeWidth="4" strokeLinecap="round" />
                            <path
                                d="M 15 50 A 35 35 0 0 1 85 50"
                                stroke="url(#brandGradient)"
                                strokeWidth="3"
                                strokeLinecap="round"
                                strokeDasharray="4 6"
                                className="opacity-50"
                            />
                        </>
                </svg>
                )}

                {/* Glow Effect */}
                <div className={`absolute inset-0 bg-blue-500/20 blur-xl rounded-full ${animated ? 'animate-pulse' : ''}`} />
            </div>

            {/* Text Mark */}
            {showText && (
                <div className="flex flex-col justify-center">
                    {variant === 'algorax' ? (
                        <>
                            <h1 dir="ltr" className={`algx ${isDarkMode ? 'text-white' : 'text-slate-800'} ${text} ${animated ? 'animate-in fade-in slide-in-from-left-4 duration-1000' : ''}`}>
                                <span>Algora<span className="algx-x" aria-hidden="true">X</span></span>
                            </h1>
                            <span className={`text-[10px] md:text-xs font-bold tracking-[0.4em] ${subTextClass} uppercase ml-0.5 leading-none`}>
                                REACH
                            </span>
                        </>
                    ) : (
                        <>
                            <h1 className={`font-black tracking-tighter ${mainTextClass} ${text} ${animated ? 'animate-in fade-in slide-in-from-left-4 duration-1000' : ''}`}>
                                Reach
                            </h1>
                            <AlgoraXMark size={sub} isDarkMode={isDarkMode} link={link} className="mt-1 ml-0.5" />
                        </>
                    )}
                </div>
            )}
        </Wrapper>
    );
};

export default BrandLogo;

