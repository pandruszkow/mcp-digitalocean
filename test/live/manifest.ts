// Writes a list of everything the live tests created that still exists, with delete commands (no token in it).
import fs from "node:fs";
import { ledger, raw, type ItemType } from "./lib.js";

const info: Record<ItemType, { api: string; doctl: string }> = {
  droplet: { api: "droplets", doctl: "doctl compute droplet delete" },
  volume: { api: "volumes", doctl: "doctl compute volume delete" },
  snapshot: { api: "snapshots", doctl: "doctl compute snapshot delete" },
  firewall: { api: "firewalls", doctl: "doctl compute firewall delete" },
  tag: { api: "tags", doctl: "doctl compute tag delete" },
  project: { api: "projects", doctl: "doctl projects delete" },
};
const order: ItemType[] = ["droplet", "volume", "snapshot", "firewall", "tag", "project"];

const live: Array<{ type: ItemType; id: string; name: string; tags: string; role: string }> = [];
for (const type of order) {
  for (const r of ledger.filter(x => x.type === type)) {
    const res = await raw("GET", `/${info[type].api}/${encodeURIComponent(String(r.id))}`);
    if (res.status !== 200) continue;
    const o = res.json?.[type] ?? res.json?.tag ?? {};
    live.push({ type, id: String(r.id), name: o.name ?? "", tags: Array.isArray(o.tags) ? o.tags.join(",") : "", role: r.role ?? "" });
  }
}

const out = [
  "# Resources left behind by the live tests",
  "",
  `${live.length} item(s) still exist. Delete droplets first (that frees volumes) and the project last (it must be empty).`,
  "",
  "| type | id | name | tags | role |",
  "|---|---|---|---|---|",
  ...live.map(r => `| ${r.type} | \`${r.id}\` | ${r.name} | ${r.tags} | ${r.role} |`),
  "",
  "```sh",
  ...live.map(r => `${info[r.type].doctl} ${r.id} --force`),
  "```",
  "",
];
const file = process.env.LIVE_MANIFEST ?? "live-manifest.md";
fs.writeFileSync(file, out.join("\n"));
console.log(out.join("\n"));
console.log(`(written to ${file})`);
