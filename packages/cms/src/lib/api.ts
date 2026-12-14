/** Thin client for the gridcms server. The session is an httpOnly cookie. */

export interface User {
  username: string;
  name: string;
  email: string;
  avatarUrl?: string;
}

export interface CommitInfo {
  id: string;
  date: string;
  author: string;
  message: string;
}

export interface RepoFile {
  path: string;
  content: string;
  commit?: CommitInfo;
}

export type CommitAction =
  | { action: "create"; path: string; content: string }
  | { action: "update"; path: string; content: string; lastCommitId: string }
  | { action: "delete"; path: string; lastCommitId: string };

export interface MediaEntry {
  id: string;
  src: string;
  name: string;
  type: string;
  size: number;
  width?: number;
  height?: number;
  alt: Record<string, string>;
  variants: { width: number; key: string }[];
  uploadedAt: string;
  uploadedBy: string;
}

export interface BuildStatus {
  state: "idle" | "building" | "live" | "failed";
  commit?: string;
  finishedAt?: string;
  pages?: number;
  issues: { path: string; message: string }[];
  error?: string;
}

export interface Status {
  head: string;
  build: BuildStatus | null;
  siteUrl: string;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: { mode?: string; error?: string; paths?: string[] },
  ) {
    super(body.error ?? `HTTP ${status}`);
  }
}

let onUnauthenticated: () => void = () => undefined;
export function setUnauthenticatedHandler(handler: () => void) {
  onUnauthenticated = handler;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(path, {
    ...init,
    credentials: "same-origin",
    headers: {
      ...(init.method && init.method !== "GET" ? { "X-GridCMS": "1" } : {}),
      ...(typeof init.body === "string"
        ? { "content-type": "application/json" }
        : {}),
      ...init.headers,
    },
  });
  const body = (await response.json().catch(() => ({}))) as T & {
    error?: string;
  };
  if (!response.ok) {
    if (response.status === 401) {
      onUnauthenticated();
    }
    throw new ApiError(response.status, body);
  }
  return body;
}

export const api = {
  me: () =>
    request<{ user: User; mode: string; storyLayouts?: string[] }>("/api/me"),
  logout: () =>
    request("/auth/logout", { method: "POST", headers: { "X-GridCMS": "1" } }),
  files: (dir = "content") =>
    request<{ head: string; files: RepoFile[] }>(
      `/api/files?dir=${encodeURIComponent(dir)}`,
    ),
  file: (path: string) =>
    request<RepoFile>(`/api/file?path=${encodeURIComponent(path)}`),
  history: (path: string) =>
    request<CommitInfo[]>(`/api/history?path=${encodeURIComponent(path)}`),
  commit: (message: string, actions: CommitAction[]) =>
    request<CommitInfo>("/api/commit", {
      method: "POST",
      body: JSON.stringify({ message, actions }),
    }),
  media: () => request<MediaEntry[]>("/api/media"),
  upload: (file: Blob, name: string) => {
    const form = new FormData();
    form.append("file", file, name);
    return request<MediaEntry>("/api/media", { method: "POST", body: form });
  },
  describeMedia: (id: string, alt: Record<string, string>) =>
    request(`/api/media/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify({ alt }),
    }),
  status: () => request<Status>("/api/status"),
};
