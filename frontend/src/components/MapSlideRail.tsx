import React from 'react';
import { CaretLeft, CaretRight, MapTrifold, SquaresFour } from '@phosphor-icons/react';
import { motion } from 'motion/react';
import { UI_COPY, type UiLang } from '@/data/i18n';
import { cn } from '@/lib/utils';

interface MapSlideRailProps {
  direction: 'to-map' | 'to-page';
  onClick: () => void;
  isAttackActive: boolean;
  untrustedCount: number;
  lang: UiLang;
}

export const MapSlideRail: React.FC<MapSlideRailProps> = ({
  direction,
  onClick,
  isAttackActive,
  untrustedCount,
  lang,
}) => {
  const t = UI_COPY[lang];
  const isToMap = direction === 'to-map';

  return (
    <button
      type="button"
      onClick={onClick}
      title={isToMap ? t.slideToMapLabel : t.slideBackToPageLabel}
      className={cn(
        'lux-surface group relative flex h-full w-[54px] shrink-0 flex-col items-center justify-between overflow-hidden rounded-2xl py-4 transition-all duration-300 cursor-pointer select-none',
        isAttackActive && isToMap
          ? 'border-[#EF4444]/45 hover:border-[#EF4444]/80'
          : 'hover:border-[#A855F7]/65 hover:bg-[#19112A]'
      )}
    >
      <div
        className={cn(
          'pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-300 group-hover:opacity-100',
          isAttackActive && isToMap
            ? 'bg-gradient-to-b from-[#EF4444]/12 via-transparent to-[#EF4444]/12'
            : 'bg-gradient-to-b from-[#A855F7]/18 via-transparent to-[#A855F7]/18'
        )}
      />

      <div className="relative z-10 flex flex-col items-center gap-2">
        <div
          className={cn(
            'flex h-9 w-9 items-center justify-center rounded-xl ring-1 transition-all',
            isAttackActive && isToMap
              ? 'bg-[#EF4444]/18 text-[#EF4444] ring-[#EF4444]/40'
              : 'bg-[#08060E] text-[#C084FC] ring-[#A855F7]/25 group-hover:bg-[#9333EA] group-hover:text-white'
          )}
        >
          {isToMap ? (
            <MapTrifold weight="duotone" className="h-4 w-4" />
          ) : (
            <SquaresFour weight="duotone" className="h-4 w-4" />
          )}
        </div>

        {isAttackActive && isToMap && (
          <span className="rounded-full bg-[#EF4444] px-1.5 py-0.5 font-mono text-[9.5px] font-extrabold text-white">
            {untrustedCount}
          </span>
        )}
      </div>

      <div className="relative z-10 flex flex-col items-center gap-3">
        <motion.div
          animate={{ x: isToMap ? [0, -3, 0] : [0, 3, 0] }}
          transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
          className="text-[#9E95B3] group-hover:text-[#F7F5FF]"
        >
          {isToMap ? (
            <CaretLeft weight="bold" className="h-4 w-4" />
          ) : (
            <CaretRight weight="bold" className="h-4 w-4" />
          )}
        </motion.div>

        <span className="writing-vertical font-mono text-[11px] font-bold tracking-[0.22em] text-[#9E95B3] transition-colors group-hover:text-[#F7F5FF]">
          {isToMap ? t.slideToMapLabel : t.slideBackToPageLabel}
        </span>
      </div>

      <div className="relative z-10 flex flex-col items-center">
        <span
          className={cn(
            'h-2 w-2 rounded-full',
            isAttackActive ? 'bg-[#EF4444] animate-pulse' : 'bg-[#10B981]'
          )}
        />
      </div>
    </button>
  );
};
