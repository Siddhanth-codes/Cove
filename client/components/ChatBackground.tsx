'use client';

import { useEffect, useState } from 'react';

interface Particle {
  width: number;
  height: number;
  background: string;
  left: number;
  top: number;
  animationDelay: number;
  animationDuration: number;
}

const ChatBackground = () => {
  const [particles, setParticles] = useState<Particle[]>([]);

  useEffect(() => {
    setParticles(
      Array.from({ length: 30 }).map((_, i) => ({
        width: 1 + Math.random() * 2,
        height: 1 + Math.random() * 2,
        background:
          i % 3 === 0
            ? 'rgba(182, 160, 255, 0.15)'
            : i % 3 === 1
              ? 'rgba(104, 156, 255, 0.12)'
              : 'rgba(255, 150, 187, 0.1)',
        left: Math.random() * 100,
        top: Math.random() * 100,
        animationDelay: Math.random() * 10,
        animationDuration: 8 + Math.random() * 12,
      }))
    );
  }, []);

  return (
    <div className="fixed inset-0 pointer-events-none overflow-hidden z-0">
      {/* Ambient gradient orbs */}
      <div
        className="absolute w-[600px] h-[600px] rounded-full opacity-[0.03]"
        style={{
          background: 'radial-gradient(circle, #b6a0ff 0%, transparent 70%)',
          top: '-10%',
          right: '-10%',
        }}
      />
      <div
        className="absolute w-[500px] h-[500px] rounded-full opacity-[0.03]"
        style={{
          background: 'radial-gradient(circle, #689cff 0%, transparent 70%)',
          bottom: '-10%',
          left: '-5%',
        }}
      />
      {/* Floating particles — only rendered client-side to avoid SSR/hydration mismatch */}
      {particles.map((p, i) => (
        <div
          key={i}
          className="absolute rounded-full animate-float"
          style={{
            width: `${p.width}px`,
            height: `${p.height}px`,
            background: p.background,
            left: `${p.left}%`,
            top: `${p.top}%`,
            animationDelay: `${p.animationDelay}s`,
            animationDuration: `${p.animationDuration}s`,
          }}
        />
      ))}
    </div>
  );
};

export default ChatBackground;
