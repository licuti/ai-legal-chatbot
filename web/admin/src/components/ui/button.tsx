import { Button as ButtonPrimitive } from '@base-ui/react/button'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

export const buttonVariants = cva(
  'inline-flex min-h-[46px] items-center justify-center gap-[9px] rounded-lg border border-transparent px-5 py-2 font-semibold no-underline transition-colors disabled:cursor-default disabled:opacity-50 aria-disabled:cursor-default aria-disabled:opacity-50',
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground hover:bg-[#153fa8]',
        outline: 'border-[#c3ccde] bg-card text-ink hover:bg-muted',
        destructive: 'border-[#e3aaa6] bg-card text-destructive hover:bg-badbg',
        link: 'min-h-11 px-1 py-2 font-normal whitespace-nowrap text-primary underline underline-offset-3',
      },
    },
    defaultVariants: { variant: 'default' },
  },
)

export type ButtonProps = Omit<ButtonPrimitive.Props, 'className'> & VariantProps<typeof buttonVariants> & { className?: string }

export function Button({ className, variant, ...props }: ButtonProps) {
  return <ButtonPrimitive data-slot="button" className={cn(buttonVariants({ variant }), className)} {...props} />
}
