import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  api,
  type MediaEntry,
  type RepoFile,
  type Status,
  type User,
} from "./api";
import { groupDocs, type Doc } from "./content";

interface RepoState {
  user: User;
  mode: string;
  /** Scene layouts the site renders, from the server. */
  storyLayouts: string[];
  files: RepoFile[];
  docs: Doc[];
  media: MediaEntry[];
  status?: Status;
  loading: boolean;
  refresh: () => Promise<void>;
  refreshMedia: () => Promise<void>;
  /** Poll the build until the given commit is live (or failed). */
  watchBuild: (commit: string) => void;
}

const RepoContext = createContext<RepoState | undefined>(undefined);

export function RepoProvider({
  user,
  mode,
  storyLayouts,
  children,
}: {
  user: User;
  mode: string;
  storyLayouts: string[];
  children: ReactNode;
}) {
  const [files, setFiles] = useState<RepoFile[]>([]);
  const [media, setMedia] = useState<MediaEntry[]>([]);
  const [status, setStatus] = useState<Status>();
  const [loading, setLoading] = useState(true);
  const timer = useRef<number | undefined>(undefined);

  const refresh = useCallback(async () => {
    const result = await api.files("content");
    setFiles(result.files);
    setLoading(false);
  }, []);

  const refreshMedia = useCallback(async () => {
    setMedia(await api.media());
  }, []);

  const watchBuild = useCallback((commit: string) => {
    window.clearTimeout(timer.current);
    const poll = async (attempt: number) => {
      const next = await api.status().catch(() => undefined);
      if (next) {
        setStatus(next);
      }
      const settled =
        next?.build?.commit === commit && next.build.state !== "building";
      if (!settled && attempt < 60) {
        timer.current = window.setTimeout(() => void poll(attempt + 1), 1000);
      }
    };
    void poll(0);
  }, []);

  useEffect(() => {
    void refresh();
    void refreshMedia();
    void api.status().then(setStatus, () => undefined);
    return () => window.clearTimeout(timer.current);
  }, [refresh, refreshMedia]);

  const value = useMemo<RepoState>(
    () => ({
      user,
      mode,
      storyLayouts,
      files,
      docs: groupDocs(files),
      media,
      status,
      loading,
      refresh,
      refreshMedia,
      watchBuild,
    }),
    [
      user,
      mode,
      storyLayouts,
      files,
      media,
      status,
      loading,
      refresh,
      refreshMedia,
      watchBuild,
    ],
  );
  return <RepoContext.Provider value={value}>{children}</RepoContext.Provider>;
}

export function useRepo(): RepoState {
  const value = useContext(RepoContext);
  if (!value) {
    throw new Error("useRepo outside RepoProvider");
  }
  return value;
}

const themeListeners = new Set<() => void>();

export function useTheme() {
  const dark = useSyncExternalStore(
    (listener) => {
      themeListeners.add(listener);
      return () => themeListeners.delete(listener);
    },
    () => document.documentElement.classList.contains("dark"),
  );
  const toggle = () => {
    const next = !dark;
    document.documentElement.classList.toggle("dark", next);
    themeListeners.forEach((listener) => listener());
    try {
      localStorage.setItem("gridcms.theme", next ? "dark" : "light");
    } catch {
      // storage unavailable
    }
  };
  return { dark, toggle };
}

export function applyStoredTheme() {
  let theme: string | null = null;
  try {
    theme = localStorage.getItem("gridcms.theme");
  } catch {
    // storage unavailable
  }
  const dark = theme
    ? theme === "dark"
    : matchMedia("(prefers-color-scheme: dark)").matches;
  document.documentElement.classList.toggle("dark", dark);
}
