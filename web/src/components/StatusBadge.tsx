'use client';

import React from 'react';

type Tone = 'success' | 'warning' | 'danger' | 'neutral' | 'black' | 'amber';

const TONE_STYLES: Record<Tone, string> = {
  success: 'bg-[#ECFDF5] text-[#065F46] border-[#A7F3D0]',
  warning: 'bg-[#FEF3C7] text-[#92400E] border-[#FDE68A]',
  danger: 'bg-[#FEF2F2] text-[#991B1B] border-[#FECACA]',
  amber: 'bg-[#FFF3E6] text-[#994606] border-[#F29B4A]',
  neutral: 'bg-[#EDE7DA] text-[#3E4A5C] border-[#D8D1C3]',
  black: 'bg-[#14213D] text-[#FFFDF8] border-[#14213D]',
};

export function StatusBadge({
  tone = 'neutral',
  children,
  className = '',
}: {
  tone?: Tone;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${TONE_STYLES[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

export function toneForEnrollment(status: string): Tone {
  switch (status) {
    case 'approved':
      return 'success';
    case 'provisional':
    case 'pending':
      return 'warning';
    case 'suspended':
    case 'rejected':
      return 'danger';
    default:
      return 'neutral';
  }
}

export function toneForWarning(level: string): Tone {
  switch (level) {
    case 'yellow':
      return 'warning';
    case 'red':
      return 'danger';
    case 'black':
      return 'black';
    default:
      return 'success';
  }
}
