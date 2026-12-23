import { cn } from '@/lib/utils'

export function Logo({ className }: { className?: string }) {
  return <a className={cn('logo', className)} href="/"><img src="/brand/logo.svg" alt="" />Rõ Luật</a>
}

/** Trang chia đôi dùng cho đăng nhập: câu giới thiệu bên trái, biểu mẫu bên phải. */
export function LoginFrame({ heading, title, children }: { heading: string; title: string; children: React.ReactNode }) {
  return (
    <main className="grid min-h-svh grid-rows-[auto_1fr] bg-background lg:grid-cols-2 lg:grid-rows-1">
      <div className="flex flex-col justify-between gap-6 bg-sidebar p-6 text-sidebar-foreground lg:p-12">
        <Logo className="self-start text-white" />
        <h1 className="max-w-md text-3xl text-white lg:text-4xl">{heading}</h1>
        <blockquote className="max-w-md font-head text-lg leading-relaxed max-lg:hidden">
          <cite className="mb-2 block font-sans text-sm not-italic">Điều 113, Bộ luật Lao động 2019</cite>
          <mark>a) 12 ngày làm việc đối với người làm công việc trong điều kiện bình thường;</mark>
        </blockquote>
      </div>
      <section className="flex w-full max-w-md flex-col gap-6 justify-self-center p-6 text-sm lg:self-center">
        <h2 className="text-3xl">{title}</h2>
        {children}
      </section>
    </main>
  )
}
