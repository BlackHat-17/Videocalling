import React from 'react';

interface NetworkWarningProps {
  profile?: string;
}

export default function NetworkWarning({ profile }: NetworkWarningProps) {
  const showWarning = profile === '180p' || profile === '360p';
  if (!showWarning) return null;
  return (
    <div className="absolute bottom-0 left-0 right-0 bg-yellow-500/80 text-black text-xs text-center py-1 font-medium pointer-events-none" role="alert">
      ⚠ Poor network — video quality reduced to {profile}
    </div>
  );
}
