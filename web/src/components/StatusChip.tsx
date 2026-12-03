import type { ReactNode } from 'react';

interface StatusChipProps {
  variant: 'active' | 'alert' | 'warning' | 'idle' | 'encrypted';
  label: string;
  pulse?: boolean;
  icon?: ReactNode;
}

const VARIANT_CLASSES: Record<StatusChipProps['variant'], { wrap: string; dot: string }> = {
  active: {
    wrap: 'bg-[#ECFDF5] text-[#009668] border-[#10B981]/25',
    dot: 'bg-[#10B981]',
  },
  alert: {
    wrap: 'bg-[#FEF2F2] text-[#BA1A1A] border-[#EF4444]/25',
    dot: 'bg-[#EF4444]',
  },
  warning: {
    wrap: 'bg-[#FFFBEB] text-[#B45309] border-[#F59E0B]/25',
    dot: 'bg-[#F59E0B]',
  },
  idle: {
    wrap: 'bg-surface-container text-on-surface-variant border-outline-variant/40',
    dot: 'bg-secondary',
  },
  encrypted: {
    wrap: 'bg-primary-slate text-white border-primary-slate',
    dot: 'bg-[#10B981]',
  },
};

export function StatusChip({ variant, label, pulse = false, icon }: StatusChipProps) {
  const styles = VARIANT_CLASSES[variant];

  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold tracking-wide font-telemetry ${styles.wrap}`}
    >
      {icon ?? (
        <span className={`h-1.5 w-1.5 rounded-full ${styles.dot} ${pulse ? 'animate-pulse' : ''}`} />
      )}
      {label}
    </span>
  );
}
