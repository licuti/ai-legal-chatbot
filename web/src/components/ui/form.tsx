import { useId } from 'react'
import { cn } from '@/lib/utils'

const control =
  'min-h-[46px] w-full rounded-lg border border-input bg-card px-[13px] py-2.5 text-base text-ink placeholder:text-[#626e88] disabled:bg-muted nav:text-[15px]'

export function Input({ className, ...props }: React.ComponentProps<'input'>) {
  return <input data-slot="input" className={cn(control, className)} {...props} />
}
export function Textarea({ className, ...props }: React.ComponentProps<'textarea'>) {
  return <textarea data-slot="textarea" className={cn(control, 'resize-y', className)} {...props} />
}
/** Ô chọn gốc của trình duyệt: gọn, dùng được bằng bàn phím và quen tay trên điện thoại. */
export function NativeSelect({ className, ...props }: React.ComponentProps<'select'>) {
  return <select data-slot="native-select" className={cn(control, className)} {...props} />
}
export function Checkbox({ className, ...props }: Omit<React.ComponentProps<'input'>, 'type'>) {
  return <input type="checkbox" data-slot="checkbox" className={cn('size-[22px] flex-none', className)} {...props} />
}
export function Label({ className, ...props }: React.ComponentProps<'label'>) {
  return <label data-slot="label" className={cn('mb-1.5 block font-semibold text-ink', className)} {...props} />
}
export function Hint({ className, ...props }: React.ComponentProps<'p'>) {
  return <p className={cn('mt-1.5 text-sm text-muted-foreground', className)} {...props} />
}

type FieldProps = {
  label: string
  id?: string
  hint?: React.ReactNode
  className?: string
  children: (props: { id: string; 'aria-describedby'?: string }) => React.ReactNode
}
/** Nhãn, ô nhập và dòng gợi ý được nối với nhau cho trình đọc màn hình. */
export function Field({ label, id: fixed, hint, className, children }: FieldProps) {
  const auto = useId()
  const id = fixed ?? auto
  return (
    <div className={cn('min-w-0', className)}>
      <Label htmlFor={id}>{label}</Label>
      {children({ id, 'aria-describedby': hint ? `${id}-hint` : undefined })}
      {hint && <Hint id={`${id}-hint`}>{hint}</Hint>}
    </div>
  )
}
