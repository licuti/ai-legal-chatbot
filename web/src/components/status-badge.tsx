import { cn } from '@/lib/utils'
import { Badge } from './ui/badge'

export type Tone = 'default' | 'ok' | 'warn' | 'bad'

/** Badge của shadcn/ui với màu theo trạng thái. */
export function StatusBadge({ tone = 'default', className, ...props }: Omit<React.ComponentProps<typeof Badge>, 'variant' | 'className'> & { tone?: Tone; className?: string }) {
  return (
    <Badge variant={tone === 'bad' ? 'destructive' : 'secondary'}
      className={cn(tone === 'default' && 'bg-foreground/8 text-muted-foreground', tone === 'ok' && 'bg-okbg text-ok', tone === 'warn' && 'bg-warnbg text-warn', className)} {...props} />
  )
}
