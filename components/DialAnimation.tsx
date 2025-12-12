'use client';

import React, { useEffect, useRef, useState } from 'react';
import anime, { AnimeInstance } from 'animejs';
import { TeacherIcon, JudgeIcon, DatasetIcon } from './Icons';
import './DialAnimation.css';

export type ActiveProcess = 'teacher' | 'judge' | 'dataset' | null;

interface DialAnimationProps {
  activeProcess: ActiveProcess;
}

const DialAnimation: React.FC<DialAnimationProps> = ({ activeProcess }) => {
  const ballRef = useRef<HTMLDivElement | null>(null);
  const trailRef = useRef<HTMLDivElement | null>(null);
  const haloRef = useRef<SVGCircleElement | null>(null);
  const gradientStop1 = useRef<SVGStopElement | null>(null);
  const gradientStop2 = useRef<SVGStopElement | null>(null);
  const gradientStop3 = useRef<SVGStopElement | null>(null);
  const idleHaloAnimation = useRef<AnimeInstance | null>(null);

  const [currentStage, setCurrentStage] = useState<ActiveProcess>('teacher');
  const animationQueue = useRef<(() => Promise<void>)[]>([]);
  const processingQueue = useRef(false);

  const radius = 130;
  const center = 150;

  const iconPositions = {
    teacher: { x: center, y: center - radius },
    judge: { x: center + radius * Math.cos(30 * (Math.PI / 180)), y: center + radius * Math.sin(30 * (Math.PI / 180)) },
    dataset: { x: center + radius * Math.cos(150 * (Math.PI / 180)), y: center + radius * Math.sin(150 * (Math.PI / 180)) },
  };

  const angleMap: Record<Exclude<ActiveProcess, null>, number> = {
    teacher: -90,
    judge: 30,
    dataset: 150,
  };

  const buildArcPath = (startAngle: number, endAngle: number) => {
    const startRad = startAngle * (Math.PI / 180);
    const endRad = endAngle * (Math.PI / 180);
    const start = { x: center + radius * Math.cos(startRad), y: center + radius * Math.sin(startRad) };
    const end = { x: center + radius * Math.cos(endRad), y: center + radius * Math.sin(endRad) };
    const largeArc = endAngle - startAngle > 180 ? 1 : 0;
    return `M ${start.x} ${start.y} A ${radius} ${radius} 0 ${largeArc} 1 ${end.x} ${end.y}`;
  };

  const queueAnimation = (fn: () => Promise<void>) => {
    animationQueue.current.push(fn);
    if (!processingQueue.current) {
      processQueue();
    }
  };

  const processQueue = async () => {
    processingQueue.current = true;
    while (animationQueue.current.length > 0) {
      const job = animationQueue.current.shift();
      if (job) {
        await job();
      }
    }
    processingQueue.current = false;
  };

  const animateToStage = (target: Exclude<ActiveProcess, null>): Promise<void> => {
    return new Promise((resolve) => {
      const ball = ballRef.current;
      const trail = trailRef.current;
      if (!ball || !trail) return resolve();

      const startAngle = angleMap[currentStage];
      let endAngle = angleMap[target];

      if (startAngle === endAngle) return resolve();

      if (endAngle < startAngle) {
        endAngle += 360;
      }

      const arcPath = buildArcPath(startAngle, endAngle);
      const pathEl = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      pathEl.setAttribute('d', arcPath);
      const pathLength = pathEl.getTotalLength();

      anime({
        targets: { progress: 0 },
        progress: pathLength,
        duration: 1600,
        easing: 'easeInOutQuad',
        update(anim) {
          const currentLength = Number(anim.animations[0].currentValue) || 0;
          const point = pathEl.getPointAtLength(currentLength);
          const transform = `translate(${point.x - 9}px, ${point.y - 9}px)`;
          ball.style.transform = transform;
          trail.style.transform = transform;

          const travelProgress = anim.progress / 100;
          trail.style.opacity = (0.25 + travelProgress * 0.5).toString();
          trail.style.filter = `blur(${18 - 8 * travelProgress}px)`;
        },
        complete: () => {
          setCurrentStage(target);
          pulseIcon(target);
          anime({
            targets: [ball, trail],
            scale: [1.05, 1],
            duration: 520,
            easing: 'easeOutElastic(1, 0.55)',
          });
          resolve();
        },
      });
    });
  };

  const pulseIcon = (stage: Exclude<ActiveProcess, null>) => {
    const el = document.getElementById(`icon-${stage}`);
    const svg = el?.querySelector('svg');
    if (!el) return;
    anime.remove([el, svg]);
    anime({
      targets: el,
      scale: [
          { value: 1.2, duration: 240, easing: 'easeOutQuad' },
          { value: 1, duration: 240, easing: 'easeInQuad' }
      ],
      rotate: [-5, 4, 0],
    });
    if (svg) {
      anime({
        targets: svg,
        filter: ['drop-shadow(0 0 6px #22d3ee)', 'drop-shadow(0 0 16px #7dd3fc)', 'drop-shadow(0 0 8px #22d3ee)'],
        duration: 620,
        easing: 'easeOutQuad',
      });
    }
  };

  useEffect(() => {
    const ball = ballRef.current;
    const trail = trailRef.current;
    const halo = haloRef.current;

    if (ball && trail && halo) {
        const initialAngle = angleMap.teacher * (Math.PI / 180);
        const x = center + radius * Math.cos(initialAngle);
        const y = center + radius * Math.sin(initialAngle);
        const initialTransform = `translate(${x - 9}px, ${y - 9}px)`;
        
        ball.style.transform = initialTransform;
        ball.style.opacity = '0';
        trail.style.transform = initialTransform;
        trail.style.opacity = '0';

        anime({
            targets: halo,
            strokeDashoffset: [anime.setDashoffset(halo), 0],
            duration: 4000,
            easing: 'linear',
            loop: true,
        });
    }
  }, []);

  useEffect(() => {
    const ball = ballRef.current;
    const trail = trailRef.current;
    if (!ball || !trail) return;

    const colors = activeProcess ? ['#00d1ff', '#0088ff', '#00d1ff'] : ['#facc15', '#f59e0b', '#facc15'];
    anime({
        targets: [gradientStop1.current, gradientStop2.current, gradientStop3.current],
        stopColor: (el, i) => colors[i],
        duration: 800,
        easing: 'easeInOutQuad'
    });

    if (activeProcess && activeProcess !== currentStage) {
        ball.style.opacity = '1';
        trail.style.opacity = '1';
        queueAnimation(() => animateToStage(activeProcess));
    } else if (activeProcess === null) {
        ball.style.opacity = '0';
        trail.style.opacity = '0';
    }
  }, [activeProcess, currentStage]);

  useEffect(() => {
    const halo = haloRef.current;
    if (!halo) return;

    idleHaloAnimation.current?.pause();
    idleHaloAnimation.current = null;

    if (activeProcess === null) {
      idleHaloAnimation.current = anime({
        targets: halo,
        strokeWidth: [6, 9],
        opacity: [0.6, 0.95],
        duration: 1800,
        direction: 'alternate',
        easing: 'easeInOutSine',
        loop: true,
      });
    } else {
      anime.set(halo, { strokeWidth: 6, opacity: 0.8 });
    }

    return () => {
      idleHaloAnimation.current?.pause();
      idleHaloAnimation.current = null;
    };
  }, [activeProcess]);

  return (
    <div className="dial-container">
      <svg width="300" height="300" className="dial-svg">
        <defs>
          <filter id="haloGlow">
            <feGaussianBlur stdDeviation="4" result="coloredBlur" />
            <feMerge>
              <feMergeNode in="coloredBlur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        <defs>
          <linearGradient id="neonGradient" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop ref={gradientStop1} offset="0%" stopColor="#facc15" />
            <stop ref={gradientStop2} offset="50%" stopColor="#f59e0b" />
            <stop ref={gradientStop3} offset="100%" stopColor="#facc15" />
          </linearGradient>
        </defs>
        <circle
          ref={haloRef}
          cx={center}
          cy={center}
          r={radius}
          stroke="url(#neonGradient)"
          strokeWidth="6"
          fill="none"
          className="halo-ring"
          filter="url(#haloGlow)"
        />
      </svg>

      <div id="icon-teacher" className="dial-icon" style={{ left: iconPositions.teacher.x, top: iconPositions.teacher.y }}>
        <TeacherIcon />
      </div>
      <div id="icon-judge" className="dial-icon" style={{ left: iconPositions.judge.x, top: iconPositions.judge.y }}>
        <JudgeIcon />
      </div>
      <div id="icon-dataset" className="dial-icon" style={{ left: iconPositions.dataset.x, top: iconPositions.dataset.y }}>
        <DatasetIcon />
      </div>

      <div ref={ballRef} className="dial-ball"></div>
      <div ref={trailRef} className="dial-trail"></div>
    </div>
  );
};

export default DialAnimation;
