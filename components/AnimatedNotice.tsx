import React, { useEffect, useRef } from 'react';
import anime from 'animejs';

type NoticeKind = 'info' | 'success' | 'warning' | 'error';

const KIND_STYLES: Record<NoticeKind, string> = {
  info: 'bg-sky-500/10 text-sky-200 border border-sky-400/40',
  success: 'bg-emerald-500/10 text-emerald-200 border border-emerald-400/40',
  warning: 'bg-amber-500/10 text-amber-200 border border-amber-400/40',
  error: 'bg-red-500/10 text-red-200 border border-red-500/40',
};

const KIND_GLOW_RGB: Record<NoticeKind, string> = {
  info: '56, 189, 248',
  success: '16, 185, 129',
  warning: '245, 158, 11',
  error: '248, 113, 113',
};

export interface AnimatedNoticeProps {
  kind?: NoticeKind;
  className?: string;
  icon?: React.ReactNode;
  children: React.ReactNode;
}

export const AnimatedNotice: React.FC<AnimatedNoticeProps> = ({
  kind = 'info',
  className = '',
  icon,
  children,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!containerRef.current) return;

    const el = containerRef.current;
    const glow = KIND_GLOW_RGB[kind];

    anime.remove(el);
    anime({
      targets: el,
      opacity: [0, 1],
      translateY: [-12, 0],
      scale: [0.98, 1],
      easing: 'easeOutExpo',
      duration: 420,
    });

    const pulse = anime({
      targets: el,
      boxShadow: [
        `0 0 0 rgba(${glow}, 0)`,
        `0 0 24px rgba(${glow}, 0.28)`,
      ],
      easing: 'easeInOutSine',
      duration: 1800,
      direction: 'alternate',
      loop: true,
      autoplay: false,
    });

    pulse.play();

    return () => {
      pulse.pause();
      anime.remove(el);
    };
  }, [kind]);

  return (
    <div
      ref={containerRef}
      className={`flex items-start gap-3 rounded-lg px-3 py-2 text-sm ${KIND_STYLES[kind]} ${className}`}
    >
      {icon && <span className="mt-0.5">{icon}</span>}
      <div className="leading-relaxed">{children}</div>
    </div>
  );
};

export default AnimatedNotice;
