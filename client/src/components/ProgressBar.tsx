interface ProgressBarProps {
  percent: number;
  label?: string;
  tone?: 'primary' | 'success' | 'warning' | 'danger';
}

export function ProgressBar({ percent, label, tone }: ProgressBarProps) {
  const clamped = Math.min(100, Math.max(0, percent));
  const resolvedTone = tone ?? (clamped === 100 ? 'success' : 'primary');

  return (
    <div
      className="progress-track"
      role="progressbar"
      aria-valuenow={clamped}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={label ?? 'Progress'}
    >
      <div
        className={`progress-fill ${resolvedTone}`}
        style={{ width: `${clamped}%` }}
      />
    </div>
  );
}
