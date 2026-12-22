interface ProgressRingProps {
  percent: number;
  label: string;
  size?: number;
  strokeWidth?: number;
}

export function ProgressRing({
  percent,
  label,
  size = 96,
  strokeWidth = 9,
}: ProgressRingProps) {
  const clamped = Math.min(100, Math.max(0, Math.round(percent)));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (clamped / 100) * circumference;

  return (
    <div className="subject-ring-item">
      <div
        className="subject-ring-box"
        style={{ width: size, height: size }}
        role="img"
        aria-label={`${label}: ${clamped}% complete`}
      >
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="#DCE8DD"
            strokeWidth={strokeWidth}
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={clamped >= 80 ? '#193D35' : '#36765D'}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
            style={{ transition: 'stroke-dashoffset 0.35s ease' }}
          />
        </svg>
        <span className="subject-ring-pct">{clamped}%</span>
      </div>
      <span className="subject-ring-label" title={label}>{label}</span>
    </div>
  );
}
