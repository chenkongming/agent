import brandLogo from '@/assets/brand-logo.png'
import { cn } from '@/lib/utils'

/** The shipped CEC / 中能拾贝 wordmark, letterboxed into the brand badge slot. */
export function BrandMark({ className, ...props }: React.ComponentProps<'span'>) {
  return (
    <span
      aria-hidden
      className={cn('inline-flex size-14 shrink-0 items-center justify-center', className)}
      {...props}
    >
      <img alt="" className="size-full object-contain" src={brandLogo} />
    </span>
  )
}
