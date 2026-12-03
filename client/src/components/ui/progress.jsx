import { cn } from '@/lib/utils';

function Progress({ className, value = 0, max = 100, tone = 'primary', ...props }) {
  const percent = Math.min(100, Math.max(0, (Number(value) / Math.max(Number(max), 1)) * 100));
  return (
    <div
      data-slot="progress"
      role="progressbar"
      aria-valuenow={Math.round(percent)}
      aria-valuemin={0}
      aria-valuemax={100}
      className={cn('h-1.5 w-full overflow-hidden rounded-full bg-muted', className)}
      {...props}
    >
      <div
        className={cn(
          'progress-sheen h-full rounded-full transition-[width] duration-500',
          tone === 'rose' && 'bg-rose',
          tone === 'press' && 'bg-press',
          tone === 'apricot' && 'bg-apricot',
          tone === 'primary' && 'bg-cobalt',
        )}
        style={{ width: `${percent}%` }}
      />
    </div>
  );
}

export { Progress };
