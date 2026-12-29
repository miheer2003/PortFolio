import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const USER = "miheer2003";
const HIDE = new Set([USER.toLowerCase()]);
const OUT = resolve("public/github.json");

const LEVEL = {
  NONE: 0,
  FIRST_QUARTILE: 1,
  SECOND_QUARTILE: 2,
  THIRD_QUARTILE: 3,
  FOURTH_QUARTILE: 4,
};

const headers = () => {
  const h = { "User-Agent": "miheerjangale.co.in", Accept: "application/vnd.github+json" };
  if (process.env.GITHUB_TOKEN) h.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  return h;
};

async function calendarFromGraphQL() {
  const query = `query($u:String!){user(login:$u){contributionsCollection{contributionCalendar{
    weeks{contributionDays{date contributionCount contributionLevel}}}}}}`;
  const r = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: { ...headers(), "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables: { u: USER } }),
  });
  if (!r.ok) throw new Error(`graphql ${r.status}`);
  const j = await r.json();
  const weeks = j.data?.user?.contributionsCollection?.contributionCalendar?.weeks;
  if (!weeks) throw new Error("graphql: no calendar");
  return weeks.map((w) =>
    w.contributionDays.map((d) => ({ d: d.date, c: d.contributionCount, l: LEVEL[d.contributionLevel] ?? 0 }))
  );
}

async function calendarFromPage() {
  const r = await fetch(`https://github.com/users/${USER}/contributions`, {
    headers: { "User-Agent": "miheerjangale.co.in", "X-Requested-With": "XMLHttpRequest" },
  });
  if (!r.ok) throw new Error(`contributions page ${r.status}`);
  const html = await r.text();

  const counts = new Map();
  for (const m of html.matchAll(/<tool-tip[^>]*for="([^"]+)"[^>]*>([^<]*)<\/tool-tip>/g)) {
    const n = /^(\d+)\s+contribution/.exec(m[2].trim());
    counts.set(m[1], n ? Number(n[1]) : 0);
  }

  const days = [];
  for (const m of html.matchAll(/<td[^>]*class="ContributionCalendar-day"[^>]*>/g)) {
    const tag = m[0];
    const d = /data-date="([\d-]+)"/.exec(tag)?.[1];
    const l = Number(/data-level="(\d)"/.exec(tag)?.[1] ?? 0);
    const id = /id="([^"]+)"/.exec(tag)?.[1] ?? "";
    if (d) days.push({ d, c: counts.get(id) ?? (l > 0 ? 1 : 0), l });
  }
  if (!days.length) throw new Error("contributions page: no days");

  days.sort((a, b) => a.d.localeCompare(b.d));
  const weeks = [];
  for (const day of days) {
    const dow = new Date(`${day.d}T00:00:00Z`).getUTCDay();
    if (!weeks.length || dow === 0) weeks.push([]);
    weeks[weeks.length - 1].push(day);
  }
  return weeks;
}

async function recentRepos() {
  const r = await fetch(`https://api.github.com/users/${USER}/repos?sort=pushed&per_page=20`, { headers: headers() });
  if (!r.ok) throw new Error(`repos ${r.status}`);
  const list = await r.json();
  return list
    .filter((x) => !x.fork && x.size > 0 && !HIDE.has(x.name.toLowerCase()))
    .slice(0, 4)
    .map((x) => ({
      name: x.name,
      desc: x.description ?? "",
      lang: x.language,
      url: x.html_url,
      pushed: x.pushed_at,
      stars: x.stargazers_count,
    }));
}

async function main() {
  const calendar = process.env.GITHUB_TOKEN
    ? calendarFromGraphQL().catch(calendarFromPage)
    : calendarFromPage();
  const [weeks, repos] = await Promise.all([calendar, recentRepos().catch(() => [])]);
  const total = weeks.flat().reduce((s, d) => s + d.c, 0);
  const payload = { user: USER, total, weeks, repos };
  const payloadKey = JSON.stringify(payload);
  try {
    const prev = JSON.parse(await readFile(OUT, "utf8"));
    const prevKey = JSON.stringify({ user: prev.user, total: prev.total, weeks: prev.weeks, repos: prev.repos });
    if (prevKey === payloadKey) {
      console.log(`Unchanged ${OUT} (${total} contributions, ${repos.length} repos)`);
      return;
    }
  } catch {
    // file does not exist yet or is unreadable
  }
  const data = { ...payload, updated: new Date().toISOString() };
  await mkdir(dirname(OUT), { recursive: true });
  await writeFile(OUT, JSON.stringify(data));
  console.log(`Wrote ${OUT} (${total} contributions, ${repos.length} repos)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
