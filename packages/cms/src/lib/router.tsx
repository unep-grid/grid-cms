import {
  useMemo,
  useSyncExternalStore,
  type ComponentProps,
  type MouseEvent,
} from "react";

/** A minimal history router: a handful of routes do not need a library. */
const listeners = new Set<() => void>();
let current = typeof window !== "undefined" ? location.href : "";
const notify = () => {
  current = location.href;
  listeners.forEach((listener) => listener());
};

/** Returns false to stay on the page (e.g. unsaved edits). */
let guard: (() => boolean) | undefined;

export function setNavigationGuard(next: (() => boolean) | undefined) {
  guard = next;
}

if (typeof window !== "undefined") {
  window.addEventListener("popstate", () => {
    if (guard && !guard()) {
      // Undo the browser's back/forward: put the page we stay on back.
      history.pushState(null, "", current);
      return;
    }
    notify();
  });
}

export function navigate(to: string, options: { replace?: boolean } = {}) {
  if (!options.replace && guard && !guard()) {
    return;
  }
  if (options.replace) {
    history.replaceState(null, "", to);
  } else {
    history.pushState(null, "", to);
  }
  notify();
}

export function useLocation(): URL {
  const href = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => location.href,
  );
  return useMemo(() => new URL(href), [href]);
}

/** Matches `/content/:collection/:key` style patterns. */
export function match(
  pattern: string,
  pathname: string,
): Record<string, string> | undefined {
  const parts = pattern.split("/").filter(Boolean);
  const actual = pathname.split("/").filter(Boolean);
  if (parts.length !== actual.length) {
    return undefined;
  }
  const params: Record<string, string> = {};
  for (const [index, part] of parts.entries()) {
    const value = actual[index] ?? "";
    if (part.startsWith(":")) {
      params[part.slice(1)] = decodeURIComponent(value);
    } else if (part !== value) {
      return undefined;
    }
  }
  return params;
}

export function Link({ href = "/", onClick, ...props }: ComponentProps<"a">) {
  const handle = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event);
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      props.target
    ) {
      return;
    }
    event.preventDefault();
    navigate(href);
  };
  return <a href={href} onClick={handle} {...props} />;
}
