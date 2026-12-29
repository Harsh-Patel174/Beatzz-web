import { useState } from 'react';
import { Disc3, Music2 } from 'lucide-react';

interface ArtworkProps {
  src?: string;
  alt: string;
  className?: string;
  rounded?: 'md' | 'lg' | 'xl' | '2xl' | 'full';
  isArtist?: boolean;
}

const ROUNDED_MAP = {
  md: 'rounded-md',
  lg: 'rounded-lg',
  xl: 'rounded-xl',
  '2xl': 'rounded-2xl',
  full: 'rounded-full',
};

export function Artwork({
  src,
  alt,
  className = 'w-12 h-12',
  rounded = 'lg',
  isArtist = false,
}: ArtworkProps) {
  const [failed, setFailed] = useState(false);
  const radius = ROUNDED_MAP[rounded];

  if (!src || failed) {
    return (
      <div
        className={`${className} ${radius} flex items-center justify-center bg-gradient-to-br from-[var(--accent-container)] via-[var(--surface-elevated)] to-[var(--surface-high)] border border-[var(--stroke)] text-[var(--accent)] shrink-0 select-none`}
        aria-hidden="true"
      >
        {isArtist ? <Disc3 className="w-1/2 h-1/2 opacity-80" /> : <Music2 className="w-1/2 h-1/2 opacity-80" />}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      onError={() => setFailed(true)}
      style={isArtist ? { objectPosition: 'center 27%' } : undefined}
      className={`${className} ${radius} object-cover ${isArtist ? '' : 'object-center'} bg-[var(--surface-elevated)] shrink-0 select-none`}
    />
  );
}
