import { cn } from '../lib/utils'

const assetPath = (path: string) => `${import.meta.env.BASE_URL}${path.replace(/^\/+/, '')}`

// Brand badge: the shipped CEC / 中能拾贝 wordmark, letterboxed into the slot.
// The installer has no theme system, so it always uses the one supplied logo.
export function BrandMark({ className, ...props }: React.ComponentProps<'span'>) {
  return (
    <span className={cn('inline-flex size-14 shrink-0 items-center justify-center', className)} {...props}>
      <img alt="" className="size-full object-contain" src={assetPath('brand-logo.png')} />
    </span>
  )
}
