import { cn } from '@/lib/utils'

/** Square monogram for cecwhermes: a warm field, an open ring, and a small block. */
export function BrandMark({ className, ...props }: React.ComponentProps<'span'>) {
  return (
    <span
      aria-hidden
      className={cn('inline-flex size-14 shrink-0 items-center justify-center', className)}
      {...props}
    >
      <svg className="size-full" viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg">
        <rect fill="#8a3d24" height="64" rx="16" width="64" />
        <path
          d="M42 16.5a16 16 0 1 0 0 31"
          fill="none"
          stroke="#f7f1e8"
          strokeLinecap="round"
          strokeWidth="6.5"
        />
        <rect fill="#e7c4a2" height="9" rx="2" width="9" x="40" y="28" />
      </svg>
    </span>
  )
}
