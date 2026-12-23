import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const badgeVariants = cva('inline-block w-fit rounded-md px-[9px] py-[3px] text-[13px] font-semibold whitespace-nowrap', {
  variants: {
    variant: {
      default: 'bg-[#e9ecf3] text-[#47526b]',
      ok: 'bg-okbg text-[#07583c]',
      warn: 'bg-warnbg text-warn',
      bad: 'bg-badbg text-destructive',
    },
  },
  defaultVariants: { variant: 'default' },
})
export type BadgeVariant = NonNullable<VariantProps<typeof badgeVariants>['variant']>

export function Badge({ className, variant, ...props }: React.ComponentProps<'span'> & VariantProps<typeof badgeVariants>) {
  return <span data-slot="badge" className={cn(badgeVariants({ variant }), className)} {...props} />
}
