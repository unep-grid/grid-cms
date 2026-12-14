import { LogIn, Moon, Sun } from "lucide-react";
import { LogoMark } from "@/components/Logo";
import { Button } from "@/components/ui/button";
import { UI_LOCALES, useI18n, type MessageKey } from "@/lib/i18n";
import { useTheme } from "@/lib/store";
import { cn } from "@/lib/utils";

function GitLabMark() {
  return (
    <svg viewBox="0 0 24 24" className="size-4" aria-hidden>
      <path
        fill="currentColor"
        d="m23.6 9.6-.03-.09-3.27-8.53a.85.85 0 0 0-1.62.06l-2.2 6.75H7.53L5.32 1.04a.85.85 0 0 0-1.62-.06L.43 9.5l-.03.09a6.07 6.07 0 0 0 2.01 7.01l.01.01.03.02 4.98 3.73 2.46 1.86 1.5 1.13a1 1 0 0 0 1.22 0l1.5-1.13 2.46-1.86 5.01-3.75.01-.01a6.08 6.08 0 0 0 2-7z"
      />
    </svg>
  );
}

/** Contour lines as a quiet backdrop, as in the mockups. */
function Contours() {
  return (
    <svg
      className="pointer-events-none absolute inset-0 size-full text-foreground/[0.05]"
      aria-hidden
    >
      <defs>
        <pattern
          id="contours"
          width="260"
          height="260"
          patternUnits="userSpaceOnUse"
        >
          {[30, 55, 80, 105].map((r) => (
            <ellipse
              key={r}
              cx="130"
              cy="130"
              rx={r * 1.25}
              ry={r}
              fill="none"
              stroke="currentColor"
              strokeWidth="1.2"
            />
          ))}
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="url(#contours)" />
    </svg>
  );
}

export function Login({
  error,
  mode,
}: {
  error: string | null;
  mode?: string;
}) {
  const { t, locale, setLocale } = useI18n();
  const { dark, toggle } = useTheme();
  const errorKey = error ? (`login.error.${error}` as MessageKey) : undefined;

  return (
    <div className="relative grid min-h-screen place-items-center overflow-hidden bg-background px-4">
      <Contours />
      <div className="absolute right-4 top-4 flex items-center gap-2">
        <div className="flex rounded-md border bg-card p-0.5">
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
          variant="outline"
          size="icon-sm"
          onClick={toggle}
          aria-label={t("common.theme")}
        >
          {dark ? <Sun /> : <Moon />}
        </Button>
      </div>

      <main className="relative w-full max-w-sm rounded-2xl border bg-card p-8 text-center shadow-sm">
        <LogoMark className="mx-auto size-11" />
        <p className="mt-3 text-xl font-semibold tracking-tight">GRID-cms</p>
        <h1 className="mt-6 text-2xl font-semibold tracking-tight">
          {t("login.title")}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {t("login.subtitle")}
        </p>
        {errorKey && (
          <p
            role="alert"
            className="mt-5 rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            {t(errorKey)}
          </p>
        )}
        <Button asChild size="lg" className="mt-6 w-full">
          <a href="/auth/login">
            {mode === "github" ? <LogIn /> : <GitLabMark />}
            {t(mode === "github" ? "login.github" : "login.sso")}
          </a>
        </Button>
        <p className="mt-4 text-xs text-muted-foreground">
          {t(mode === "github" ? "login.github.note" : "login.note")}
        </p>
        {mode === "mock" && (
          <p className="mt-6 border-t pt-4 text-[11px] text-muted-foreground">
            {t("login.mock")}
          </p>
        )}
      </main>
    </div>
  );
}
