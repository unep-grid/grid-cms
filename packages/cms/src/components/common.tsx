import { Check, ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { Badge, StatusDot } from "@/components/ui/badge";
import { useI18n } from "@/lib/i18n";
import { Link } from "@/lib/router";
import { cn } from "@/lib/utils";

export function PageHeader({
  crumbs = [],
  title,
  subtitle,
  actions,
}: {
  crumbs?: { label: string; href?: string }[];
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 pb-6">
      <div className="min-w-0">
        {crumbs.length > 0 && (
          <nav
            aria-label="Breadcrumb"
            className="mb-2 flex items-center gap-1 text-[13px] text-muted-foreground"
          >
            {crumbs.map((crumb, index) => (
              <span key={crumb.label} className="flex items-center gap-1">
                {index > 0 && <ChevronRight className="size-3.5" />}
                {crumb.href ? (
                  <Link href={crumb.href} className="hover:text-foreground">
                    {crumb.label}
                  </Link>
                ) : (
                  <span>{crumb.label}</span>
                )}
              </span>
            ))}
          </nav>
        )}
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {subtitle && (
          <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>
        )}
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2">{actions}</div>
      )}
    </div>
  );
}

export function StatusBadge({ status }: { status: unknown }) {
  const { t } = useI18n();
  if (status === "published") {
    return (
      <Badge variant="success">
        <StatusDot />
        {t("status.published")}
      </Badge>
    );
  }
  return (
    <Badge variant="muted">
      <StatusDot />
      {t("status.draft")}
    </Badge>
  );
}

/** EN ✓ FR ✓ style language chips. */
export function LocaleChip({
  locale,
  state,
  active,
}: {
  locale: string;
  state: "published" | "draft" | "missing";
  active?: boolean;
}) {
  const { t } = useI18n();
  return (
    <span
      title={`${locale.toUpperCase()}: ${t(`status.${state}`)}`}
      className={cn(
        "inline-flex h-5 items-center gap-0.5 rounded border px-1.5 text-[11px] font-semibold uppercase",
        state === "missing" && "border-dashed text-muted-foreground/60",
        state === "draft" && "text-muted-foreground",
        active && "border-foreground",
      )}
    >
      {locale}
      {state === "published" && (
        <Check className="size-3 text-success" strokeWidth={3} />
      )}
    </span>
  );
}

export function Card({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={cn("rounded-xl border bg-card", className)}>
      {children}
    </section>
  );
}

export function Page({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "mx-auto w-full max-w-6xl px-4 py-6 lg:px-8 lg:py-8",
        className,
      )}
    >
      {children}
    </div>
  );
}
