import { cn } from '@/lib/utils'

export function Card({ className, ...props }: React.ComponentProps<'section'>) {
  return (
    <section data-slot="card" className={cn('mb-5 rounded-xl border bg-card px-4 py-[18px] nav:p-[22px]', className)} {...props} />
  )
}
export function CardTitle({ className, ...props }: React.ComponentProps<'h2'>) {
  return <h2 data-slot="card-title" className={cn('mb-3 text-xl', className)} {...props} />
}
