import React from 'react';
import ReachMark from './ReachMark';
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
                    <ReachMark size={w} className="relative z-10 drop-shadow-[0_0_15px_rgba(124,92,255,0.5)]" />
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

