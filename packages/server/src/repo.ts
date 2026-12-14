import { execFile } from "node:child_process";
import { cp, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { promisify } from "node:util";
import type { User } from "./session.ts";

const exec = promisify(execFile);

export interface CommitInfo {
  id: string;
  date: string;
  author: string;
  message: string;
}

export interface RepoFile {
  path: string;
  content: string;
  /** Last commit touching this file. */
  commit?: CommitInfo;
}

export type CommitAction =
  | { action: "create"; path: string; content: string }
  | { action: "update"; path: string; content: string; lastCommitId: string }
  | { action: "delete"; path: string; lastCommitId: string };

export interface CommitRequest {
  message: string;
  author: User;
  actions: CommitAction[];
}

export class ConflictError extends Error {
  constructor(readonly paths: string[]) {
    super(`Changed since you opened it: ${paths.join(", ")}`);
  }
}

export interface Repo {
  head(): Promise<string>;
  /** Files under `dir`, with content and last commit. */
  files(dir: string, revision?: string): Promise<RepoFile[]>;
  read(path: string): Promise<RepoFile | undefined>;
  commit(request: CommitRequest): Promise<CommitInfo>;
  history(path: string, limit?: number): Promise<CommitInfo[]>;
  /** Local working tree to build from. */
  workdir(): Promise<string>;
}

/** Serializes async work: one commit at a time. */
export function mutex() {
  let last: Promise<unknown> = Promise.resolve();
  return <T>(task: () => Promise<T>): Promise<T> => {
    const run = last.then(task, task);
    last = run.catch(() => undefined);
    return run;
  };
}

const FORMAT = "%H%x1f%cI%x1f%an%x1f%s";

function parseLog(line: string): CommitInfo {
  const [id = "", date = "", author = "", message = ""] = line.split("\x1f");
  return { id, date, author, message };
}

/**
 * A local git repository standing in for GitLab: real commits, same
 * conflict rules as the Commits API with `last_commit_id`.
 */
export async function localRepo(dir: string, seed: string): Promise<Repo> {
  const root = resolve(dir);
  const git = async (...args: string[]) =>
    (await exec("git", args, { cwd: root, maxBuffer: 64 * 1024 * 1024 }))
      .stdout;

  const exists = await stat(join(root, ".git")).then(
    () => true,
    () => false,
  );
  if (!exists) {
    await mkdir(root, { recursive: true });
    for (const part of [
      "content",
      "stories",
      "stories.ts",
      "embeds.ts",
      "public",
      "templates",
      "gridcms.config.ts",
      "package.json",
    ]) {
      await cp(join(seed, part), join(root, part), { recursive: true }).catch(
        () => undefined,
      );
    }
    await writeFile(join(root, "media.json"), "[]\n");
    await git("init", "-q", "-b", "main");
    await git("add", "-A");
    await git(
      "-c",
      "user.name=gridcms",
      "-c",
      "user.email=gridcms@localhost",
      "commit",
      "-q",
      "-m",
      "chore: seed site",
    );
  }

  const inside = (path: string) => {
    const full = resolve(root, path);
    if (!full.startsWith(root + sep)) {
      throw new Error(`Path escapes the repo: ${path}`);
    }
    return full;
  };

  const lastCommit = async (path: string): Promise<CommitInfo | undefined> => {
    const line = (
      await git("log", "-1", `--format=${FORMAT}`, "--", path)
    ).trim();
    return line ? parseLog(line) : undefined;
  };

  const read = async (path: string): Promise<RepoFile | undefined> => {
    try {
      const content = await readFile(inside(path), "utf8");
      return { path, content, commit: await lastCommit(path) };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        return undefined;
      }
      throw error;
    }
  };

  const lock = mutex();

  return {
    async head() {
      return (await git("rev-parse", "HEAD")).trim();
    },

    async files(dir) {
      const listed = (await git("ls-files", "-z", "--", dir))
        .split("\0")
        .filter(Boolean);
      // One log pass gives the last commit of every file.
      const log = await git(
        "log",
        `--format=\x1e${FORMAT}`,
        "--name-only",
        "--",
        dir,
      );
      const last = new Map<string, CommitInfo>();
      for (const block of log.split("\x1e").filter(Boolean)) {
        const [header = "", ...names] = block.split("\n");
        const info = parseLog(header);
        for (const name of names.filter(Boolean)) {
          if (!last.has(name)) {
            last.set(name, info);
          }
        }
      }
      return Promise.all(
        listed.map(async (path) => ({
          path,
          content: await readFile(inside(path), "utf8"),
          commit: last.get(path),
        })),
      );
    },

    read,

    commit(request) {
      return lock(async () => {
        const conflicts: string[] = [];
        for (const action of request.actions) {
          const current = await lastCommit(action.path);
          const present = await stat(inside(action.path)).then(
            () => true,
            () => false,
          );
          if (
            action.action === "create"
              ? present
              : current?.id !== action.lastCommitId
          ) {
            conflicts.push(action.path);
          }
        }
        if (conflicts.length > 0) {
          throw new ConflictError(conflicts);
        }
        const paths = request.actions.map((action) => action.path);
        try {
          for (const action of request.actions) {
            const full = inside(action.path);
            if (action.action === "delete") {
              await rm(full);
            } else {
              await mkdir(dirname(full), { recursive: true });
              await writeFile(full, action.content);
            }
          }
          await git("add", "-A", "--", ...paths);
          const { name, email } = request.author;
          await git(
            "-c",
            `user.name=${name}`,
            "-c",
            `user.email=${email}`,
            "commit",
            "-q",
            "-m",
            request.message,
          );
        } catch (error) {
          // All or nothing: put every touched path back to HEAD.
          await git("reset", "-q", "HEAD", "--", ...paths).catch(
            () => undefined,
          );
          for (const path of paths) {
            const tracked = await git("cat-file", "-e", `HEAD:${path}`).then(
              () => true,
              () => false,
            );
            if (tracked) {
              await git("checkout", "HEAD", "--", path);
            } else {
              await rm(inside(path), { force: true });
            }
          }
          throw error;
        }
        return parseLog((await git("log", "-1", `--format=${FORMAT}`)).trim());
      });
    },

    async history(path, limit = 20) {
      const out = await git(
        "log",
        `-${limit}`,
        `--format=${FORMAT}`,
        "--",
        path,
      );
      return out.split("\n").filter(Boolean).map(parseLog);
    },

    async workdir() {
      return root;
    },
  };
}
