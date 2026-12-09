import { useState } from 'react';

interface AcademyLogoProps {
  size?: number;
  variant?: 'navy' | 'light';
  className?: string;
}

const SIZE_CLASSES: Record<number, string> = {
  32: 'w-8 h-8',
  34: 'w-9 h-9',
  38: 'w-10 h-10',
  40: 'w-10 h-10',
  42: 'w-11 h-11',
  44: 'w-11 h-11',
  72: 'w-18 h-18',
};

export const ACADEMY_LOGO_SRC =
  '/assets/aistudio/WhatsApp_Image_2026-11-09_at_4.51.43_PM__1__82548d8d.jpeg';

export function AcademyLogo({
  size = 44,
  variant = 'navy',
  className = '',
}: AcademyLogoProps) {
  const [imgError, setImgError] = useState(false);
  const sizeClass = SIZE_CLASSES[size] ?? 'w-11 h-11';
  const ringClass =
    variant === 'navy'
      ? 'ring-2 ring-white/25 bg-white'
      : 'ring-1 ring-slate-200 bg-white';

  return (
    <div
      className={`${sizeClass} ${ringClass} rounded-full overflow-hidden shrink-0 flex items-center justify-center ${className}`}
    >
      {!imgError ? (
        <img
          src={ACADEMY_LOGO_SRC}
          alt="Kadalarasan Silambam Sports & Martial Arts Academy Logo"
          referrerPolicy="no-referrer"
          onError={() => setImgError(true)}
          className="w-full h-full object-cover"
        />
      ) : (
        <span className="text-xs font-bold text-[#0A192F] select-none">KS</span>
      )}
    </div>
  );
}
