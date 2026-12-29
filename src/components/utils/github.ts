import type { GithubData } from "../../../api/github";

let pending: Promise<GithubData> | null = null;

const fetchJson = async (url: string): Promise<GithubData> => {
  const r = await fetch(url);
  const ct = r.headers.get("content-type") ?? "";
  if (!r.ok || !ct.includes("application/json")) throw new Error(`${url} ${r.status}`);
  return (await r.json()) as GithubData;
};

/** One request per page view, shared by every widget that needs it.
 * Uses /api/github during local dev, and static /github.json (updated daily via GitHub Actions) in production. */
export const getGithub = () => {
  const isLocal = typeof window !== "undefined" && /^(localhost|127\.0\.0\.1)$/.test(window.location.hostname);
  return (pending ??= (
    isLocal
      ? fetchJson("/api/github").catch(() => fetchJson(`${import.meta.env.BASE_URL}github.json`))
      : fetchJson(`${import.meta.env.BASE_URL}github.json`)
  ).catch((e) => {
    pending = null; // allow a retry later
    throw e;
  }));
};
