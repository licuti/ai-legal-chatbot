export function Logo({ className }: { className?: string }) {
  return <a className={`logo ${className ?? ''}`} href="/"><img src="/brand/logo.svg" alt="" />Rõ Luật</a>
}

/** Trang chia đôi dùng cho đăng nhập: câu giới thiệu bên trái, biểu mẫu bên phải. */
export function LoginFrame({ heading, title, children }: { heading: string; title: string; children: React.ReactNode }) {
  return (
    <main className="grid min-h-screen grid-rows-[auto_1fr] bg-card nav:grid-cols-2 nav:grid-rows-1">
      <div className="flex flex-col justify-between gap-[18px] bg-night px-5 py-6 text-[#dbe5ff] nav:gap-10 nav:px-12 nav:py-10">
        <Logo className="self-start text-white" />
        <h1 className="max-w-[12em] text-[clamp(28px,3vw,42px)] text-white">{heading}</h1>
        <blockquote className="max-w-[30em] font-head text-lg leading-[1.7] max-nav:hidden">
          <cite className="mb-2 block font-sans text-sm not-italic">Điều 113, Bộ luật Lao động 2019</cite>
          <mark>a) 12 ngày làm việc đối với người làm công việc trong điều kiện bình thường;</mark>
        </blockquote>
      </div>
      <section className="w-full max-w-[440px] self-start justify-self-center px-6 py-8 nav:self-center">
        <h2 className="mb-2.5 text-[29px]">{title}</h2>
        {children}
      </section>
    </main>
  )
}
