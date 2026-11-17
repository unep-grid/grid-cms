import {
  ChevronDown,
  ExternalLink,
  FileText,
  Image,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Newspaper,
  Sun,
  X,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { BuildBadge } from "@/components/BuildBadge";
import { Logo } from "@/components/Logo";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/overlays";
import { collections } from "@/lib/content";
import { UI_LOCALES, useI18n } from "@/lib/i18n";
import { Link, useLocation } from "@/lib/router";
import { useRepo, useTheme } from "@/lib/store";
import { cn } from "@/lib/utils";

const COLLECTION_ICONS: Record<string, typeof FileText> = { news: Newspaper };

function NavItem({
  href,
  icon: Icon,
  children,
  active,
  onNavigate,
}: {
  href: string;
  icon: typeof FileText;
  children: ReactNode;
  active: boolean;
  onNavigate: () => void;
}) {
  return (
    <Link
      href={href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground",
        active && "bg-accent font-medium text-foreground",
      )}
    >
      <Icon className="size-4" />
      {children}
    </Link>
  );
}

export function AppShell({
  children,
  onSignOut,
}: {
  children: ReactNode;
  onSignOut: () => void;
}) {
  const { t, locale, setLocale } = useI18n();
  const { user, mode, status } = useRepo();
  const { dark, toggle } = useTheme();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);

  const sidebar = (
    <nav className="flex h-full flex-col gap-1 p-3" aria-label="Main">
      <div className="mb-4 flex items-center justify-between px-2 pt-1">
        <Logo />
        <Button
          variant="ghost"
          size="icon-sm"
          className="lg:hidden"
          onClick={close}
          aria-label={t("common.close")}
        >
          <X />
        </Button>
      </div>
      <NavItem
        href="/"
        icon={LayoutDashboard}
        active={pathname === "/"}
        onNavigate={close}
      >
        {t("nav.dashboard")}
      </NavItem>
      <p className="mt-3 px-2.5 pb-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
        {t("nav.content")}
      </p>
      {collections.map((collection) => (
        <NavItem
          key={collection.name}
          href={`/content/${collection.name}`}
          icon={COLLECTION_ICONS[collection.name] ?? FileText}
          active={pathname.startsWith(`/content/${collection.name}`)}
          onNavigate={close}
        >
          {collection.label[locale] ?? collection.name}
        </NavItem>
      ))}
      <NavItem
        href="/media"
        icon={Image}
        active={pathname === "/media"}
        onNavigate={close}
      >
        {t("nav.media")}
      </NavItem>
      {status?.siteUrl && (
        <a
          href={status.siteUrl}
          target="_blank"
          rel="noreferrer"
          className="mt-3 flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <ExternalLink className="size-4" />
          {t("nav.site")}
        </a>
      )}
      <div className="mt-auto">
        {mode === "mock" && (
          <p className="mb-2 rounded-md border border-dashed px-2.5 py-2 text-[11px] leading-snug text-muted-foreground">
            Demo · mock GitLab · local git repo
          </p>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger className="flex w-full items-center gap-2.5 rounded-md p-2 text-left hover:bg-accent cursor-pointer">
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-secondary text-sm font-medium">
              {user.name.charAt(0)}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">
                {user.name}
              </span>
              <span className="block truncate text-xs text-muted-foreground">
                @{user.username}
              </span>
            </span>
            <ChevronDown className="size-4 text-muted-foreground" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-56">
            <DropdownMenuItem onSelect={onSignOut}>
              <LogOut />
              {t("common.signout")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </nav>
  );

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[232px_1fr]">
      <aside className="sticky top-0 hidden h-screen border-r bg-sidebar lg:block">
        {sidebar}
      </aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={close} />
          <aside className="absolute inset-y-0 left-0 w-64 border-r bg-sidebar shadow-xl">
            {sidebar}
          </aside>
        </div>
      )}
      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-background/85 px-4 backdrop-blur lg:px-6">
          <Button
            variant="ghost"
            size="icon-sm"
            className="lg:hidden"
            onClick={() => setOpen(true)}
            aria-label="Menu"
          >
            <Menu />
          </Button>
          <div className="flex-1" />
          <BuildBadge />
          <div
            className="flex rounded-md border p-0.5"
            role="group"
            aria-label={t("common.language")}
          >
            {UI_LOCALES.map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => setLocale(code)}
                aria-pressed={locale === code}
                className={cn(
                  "rounded px-2 py-0.5 text-xs font-medium text-muted-foreground cursor-pointer",
                  locale === code && "bg-secondary text-foreground",
                )}
              >
                {code.toUpperCase()}
              </button>
            ))}
          </div>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={toggle}
            aria-label={t("common.theme")}
          >
            {dark ? <Sun /> : <Moon />}
          </Button>
        </header>
        <main className="min-w-0 flex-1">{children}</main>
      </div>
    </div>
  );
}
