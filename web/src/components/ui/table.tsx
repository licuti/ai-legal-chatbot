import { cn } from '@/lib/utils'

export function Table({ className, ...props }: React.ComponentProps<'table'>) {
  return <table data-slot="table" className={cn('w-full border-collapse', className)} {...props} />
}
export function TableHead({ className, ...props }: React.ComponentProps<'th'>) {
  return (
    <th
      data-slot="table-head"
      className={cn('pr-4 pb-[13px] text-left text-sm font-semibold whitespace-nowrap text-muted-foreground last:pr-0', className)}
      {...props}
    />
  )
}
export function TableCell({ className, ...props }: React.ComponentProps<'td'>) {
  return (
    <td data-slot="table-cell" className={cn('border-t py-[13px] pr-4 text-left whitespace-nowrap last:pr-0', className)} {...props} />
  )
}
export const numeric = 'text-right tabular-nums'
