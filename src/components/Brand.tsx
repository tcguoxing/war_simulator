interface BrandProps {
  compact?: boolean;
  subtitle?: string;
  tone?: 'light' | 'ink';
}

export function Brand({ compact = false, subtitle = '作战指挥系统', tone = 'ink' }: BrandProps) {
  return (
    <div className={`brand brand--${tone}${compact ? ' brand--compact' : ''}`}>
      <span className="brand__emblem" aria-hidden="true">
        <svg viewBox="0 0 44 44" width="100%" height="100%">
          <circle cx="22" cy="22" r="20.5" fill="none" stroke="currentColor" strokeWidth="1" opacity=".45" />
          <circle cx="22" cy="22" r="15.5" fill="none" stroke="currentColor" strokeWidth="1" strokeDasharray="1.5 3.5" opacity=".6" />
          <path d="M22 6.5v6M22 31.5v6M6.5 22h6M31.5 22h6" stroke="currentColor" strokeWidth="1.2" opacity=".55" />
          <path
            d="M22 9.6l3.5 7.3 8 .9-5.9 5.6 1.5 8-7.1-3.9-7.1 3.9 1.5-8-5.9-5.6 8-.9z"
            fill="#d84532"
            stroke="#06161c"
            strokeWidth=".8"
          />
          <circle cx="22" cy="22" r="1.8" fill="#f8f4e9" />
        </svg>
      </span>
      <span className="brand__text">
        <span className="brand__name">战争模拟器</span>
        {!compact && (
          <span className="brand__sub">
            <span className="brand__en">WAR SIMULATOR</span>
            <span className="brand__dot" aria-hidden="true" />
            <span>{subtitle}</span>
          </span>
        )}
      </span>
    </div>
  );
}
