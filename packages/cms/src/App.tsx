import { useEffect, useState } from "react";
import { Toaster } from "sonner";
import { AppShell } from "./components/AppShell";
import { ApiError, api, setUnauthenticatedHandler, type User } from "./lib/api";
import { match, navigate, useLocation } from "./lib/router";
import { RepoProvider, useTheme } from "./lib/store";
import { ContentList } from "./pages/ContentList";
import { Dashboard } from "./pages/Dashboard";
import { Editor } from "./pages/Editor";
import { Login } from "./pages/Login";
import { MediaLibrary } from "./pages/MediaLibrary";
import { StoryEditor } from "./pages/StoryEditor";

type Auth =
  | { state: "loading" }
  | { state: "out" }
  | { state: "in"; user: User; mode: string; storyLayouts: string[] };

export function App() {
  const [auth, setAuth] = useState<Auth>({ state: "loading" });
  const [mode, setMode] = useState<string>();
  const location = useLocation();
  const { dark } = useTheme();

  useEffect(() => {
    setUnauthenticatedHandler(() => setAuth({ state: "out" }));
    api.me().then(
      ({ user, mode, storyLayouts }) => {
        setMode(mode);
        setAuth({ state: "in", user, mode, storyLayouts: storyLayouts ?? [] });
      },
      (error) => {
        if (error instanceof ApiError) {
          setMode(error.body.mode);
        }
        setAuth({ state: "out" });
      },
    );
  }, []);

  useEffect(() => {
    if (auth.state === "out" && location.pathname !== "/login") {
      navigate(`/login${location.search}`, { replace: true });
    }
    if (auth.state === "in" && location.pathname === "/login") {
      navigate("/", { replace: true });
    }
  }, [auth.state, location.pathname, location.search]);

  const toaster = (
    <Toaster
      theme={dark ? "dark" : "light"}
      position="bottom-right"
      richColors
    />
  );

  if (auth.state === "loading") {
    return null;
  }
  if (auth.state === "out") {
    return (
      <>
        <Login mode={mode} error={location.searchParams.get("error")} />
        {toaster}
      </>
    );
  }

  const path = location.pathname;
  let page;
  let params: Record<string, string> | undefined;
  if ((params = match("/content/:collection/:key", path))) {
    page = (
      <Editor
        key={`${params.collection}/${params.key}`}
        collection={params.collection ?? ""}
        docKey={params.key ?? ""}
      />
    );
  } else if ((params = match("/content/:collection", path))) {
    page = (
      <ContentList
        key={params.collection}
        collection={params.collection ?? ""}
      />
    );
  } else if ((params = match("/stories/:slug", path))) {
    page = <StoryEditor key={params.slug} slug={params.slug ?? ""} />;
  } else if (match("/media", path)) {
    page = <MediaLibrary />;
  } else {
    page = <Dashboard />;
  }

  return (
    <RepoProvider
      user={auth.user}
      mode={auth.mode}
      storyLayouts={auth.storyLayouts}
    >
      <AppShell
        onSignOut={async () => {
          await api.logout().catch(() => undefined);
          setAuth({ state: "out" });
        }}
      >
        {page}
      </AppShell>
      {toaster}
    </RepoProvider>
  );
}
