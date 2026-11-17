import { execFileSync } from "node:child_process";
const cutoff = "2026-11-03";
for (const p of process.argv.slice(2)) {
  const t = JSON.parse(
    execFileSync("npm", ["view", p, "time", "--json"], { encoding: "utf8" }),
  );
  const ok = Object.entries(t)
    .filter(([v, d]) => /^\d+\.\d+\.\d+$/.test(v) && d.slice(0, 10) < cutoff)
    .sort((a, b) => (a[1] < b[1] ? -1 : 1));
  const last = ok.at(-1);
  console.log(`${p}@${last[0]}  ${last[1].slice(0, 10)}`);
}
