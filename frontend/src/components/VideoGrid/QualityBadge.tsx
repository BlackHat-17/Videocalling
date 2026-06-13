import React from 'react';

interface QualityBadgeProps {
  profile?: string;
}

const profileColors: Record<string, string> = {
  '720p': 'bg-green-500',
  '480p': 'bg-yellow-400 text-black',
  '360p': 'bg-orange-500',
  '180p': 'bg-red-500',
};

export default function QualityBadge({ profile }: QualityBadgeProps) {
  if (!profile) return null;
  const colorClass = profileColors[profile] ?? 'bg-gray-500';
  return (
    <span className={`inline-flex items-center text-xs px-1.5 py-0.5 rounded-full text-white font-mono ${colorClass}`}>
      {profile}
    </span>
  );
}
