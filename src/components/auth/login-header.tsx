export function LoginHeader({
  title = "ورود به فرش سقطچی",
  description = "با شماره موبایل خود وارد شوید",
}: {
  title?: string;
  description?: string;
}) {
  return (
    <div className="mb-6 text-center">
      <span className="mx-auto mb-3 flex size-10 items-center justify-center rounded-[var(--radius-md)] bg-primary text-sm font-bold text-primary-foreground">
        س
      </span>
      <h1 className="text-lg font-semibold text-foreground">{title}</h1>
      <p className="mt-1 text-xs text-muted">{description}</p>
    </div>
  );
}
