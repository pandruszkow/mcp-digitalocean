import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { setup, text, type Router } from "./helpers.js";
import { loadConfig } from "../src/config.js";

let t: ReturnType<typeof setup> | undefined;
afterEach(() => t?.restore());

const TAGS = { DO_MCP_MUTATION_TAGS: "ai-managed" };
const BOTH = { ...TAGS, DO_MCP_MUTATION_NAME_PREFIXES: "mcp-" };
const PROT = { ...BOTH, DO_MCP_PROTECTED_TAGS: "do-not-delete" };
const FW = (n: number) => `00000000-0000-0000-0000-00000000000${n}`;
const VOL1 = "11111111-1111-1111-1111-111111111111"; // permitted by tag
const VOL2 = "22222222-2222-2222-2222-222222222222"; // production
const SNAP = "33333333-3333-3333-3333-333333333333"; // permitted but protected
const rule = { protocol: "tcp", ports: "443", sources: { addresses: ["0.0.0.0/0"] } };

// [name, tags]
const DROPLETS: Record<number, [string, string[]]> = {
  1: ["web", ["ai-managed"]], //                    permitted by tag
  2: ["prod-db", ["prod"]], //                      production
  3: ["mcp-worker", []], //                         permitted by name (when prefixes are configured)
  4: ["web2", ["ai-managed", "do-not-delete"]], //  permitted, but protected
  5: ["mcp-keep", ["do-not-delete"]], //            permitted by name, but protected
};
const FIREWALLS: Record<string, { name: string; tags: string[]; droplet_ids: number[] }> = {
  [FW(1)]: { name: "fw-ours", tags: ["ai-managed"], droplet_ids: [1] },
  [FW(2)]: { name: "mcp-fw", tags: ["prod"], droplet_ids: [] }, //   prefixed name, reaches production
  [FW(3)]: { name: "mcp-empty", tags: [], droplet_ids: [] }, //      empty, ours by name
  [FW(4)]: { name: "empty", tags: [], droplet_ids: [] }, //          empty, owner unknown
  [FW(5)]: { name: "fw-mixed", tags: [], droplet_ids: [1, 2] }, //   reaches one of ours and one production Droplet
  [FW(6)]: { name: "fw-one", tags: [], droplet_ids: [1] }, //        one Droplet, plain name
};
const IMAGES: Record<number, [string, string[] | null]> = { 42: ["mcp-golden", null], 43: ["prod-golden", null], 44: ["x", ["ai-managed", "do-not-delete"]] };

let failTagsPost = false;
const router: Router = (m, p) => {
  let x: RegExpExecArray | null;
  if (m === "GET" && (x = /^\/v2\/droplets\/(\d+)$/.exec(p)) && DROPLETS[+x[1]!]) return { json: { droplet: { id: +x[1]!, name: DROPLETS[+x[1]!]![0], tags: DROPLETS[+x[1]!]![1] } } };
  if (m === "GET" && p.startsWith("/v2/droplets?tag_name=ai-managed")) return { json: { droplets: [{ id: 1, tags: ["ai-managed"] }, { id: 4, tags: ["ai-managed", "do-not-delete"] }] } };
  if (m === "GET" && p.startsWith("/v2/droplets?tag_name=")) return { json: { droplets: [] } };
  if (m === "GET" && (x = /^\/v2\/firewalls\/([0-9a-f-]{36})$/.exec(p)) && FIREWALLS[x[1]!]) return { json: { firewall: { id: x[1], ...FIREWALLS[x[1]!] } } };
  if (m === "GET" && p === `/v2/volumes/${VOL1}`) return { json: { volume: { name: "data", tags: ["ai-managed"], region: { slug: "nyc3" } } } };
  if (m === "GET" && p === `/v2/volumes/${VOL2}`) return { json: { volume: { name: "prod-data", tags: ["prod"], region: { slug: "nyc3" } } } };
  if (m === "GET" && p === `/v2/snapshots/${SNAP}`) return { json: { snapshot: { name: "keep", tags: ["ai-managed", "do-not-delete"] } } };
  if (m === "GET" && (x = /^\/v2\/images\/(\d+)$/.exec(p)) && IMAGES[+x[1]!]) return { json: { image: { name: IMAGES[+x[1]!]![0], tags: IMAGES[+x[1]!]![1] } } };
  if (m === "GET" && p === "/v2/actions/7") return { json: { action: { id: 7, status: "completed", type: "snapshot" } } };
  if (m === "GET") return { json: { ok: true } };
  if (m === "POST" && /\/tags$/.test(p) && failTagsPost) return { status: 500, json: { id: "server_error", message: "boom" } };
  if (m === "POST" && /\/(actions)$/.test(p)) return { status: 201, json: { action: { id: 7, status: "in-progress" } } };
  if (m === "POST" && /\/snapshots$/.test(p)) return { status: 201, json: { snapshot: { id: "s" } } };
  if (m === "POST" && /^\/v2\/firewalls\/[^/]+\/(rules|droplets|tags)$/.test(p)) return { status: 204 };
  if (m === "POST") return { status: 202, json: { created: true } };
  if (m === "DELETE") return { status: 204 };
};
const muts = () => t!.mutations().map(c => `${c.method} ${c.path}`);

describe("firewalls: everything a firewall reaches, before and after a change, must be permitted", () => {
  test("add_firewall_rules on a firewall that only reaches our Droplets", async () => {
    t = setup(router, BOTH);
    assert.equal((await t.call("add_firewall_rules", { id: FW(1), inbound_rules: [rule] })).isError, undefined);
    assert.deepEqual(muts(), [`POST /v2/firewalls/${FW(1)}/rules`]);
    assert.deepEqual(t.mutations()[0]!.body, { inbound_rules: [rule] });
  });
  test("refused when the firewall reaches production by tag, even with a prefixed name", async () => {
    t = setup(router, BOTH);
    assert.match(text(await t.call("add_firewall_rules", { id: FW(2), inbound_rules: [rule] })), /not permitted: \[prod\]/);
    assert.equal(t.mutations().length, 0);
  });
  test("refused when one of the firewall's Droplets is production", async () => {
    t = setup(router, BOTH);
    assert.match(text(await t.call("add_firewall_rules", { id: FW(5), inbound_rules: [rule] })), /Droplet 2 has no permitted tags/);
    assert.equal(t.mutations().length, 0);
  });
  test("an empty firewall is ours only by a prefixed name", async () => {
    t = setup(router, BOTH);
    assert.equal((await t.call("add_firewall_rules", { id: FW(3), inbound_rules: [rule] })).isError, undefined);
    assert.match(text(await t.call("add_firewall_rules", { id: FW(4), inbound_rules: [rule] })), /cannot be verified/);
    t.restore();
    t = setup(router, TAGS); // no prefixes configured: an empty firewall is nobody's
    assert.match(text(await t.call("add_firewall_rules", { id: FW(3), inbound_rules: [rule] })), /cannot be verified/);
    assert.equal(t.mutations().length, 0);
  });
  test("remove_firewall_rules sends a DELETE with the rules in the body", async () => {
    t = setup(router, BOTH);
    assert.equal((await t.call("remove_firewall_rules", { id: FW(1), inbound_rules: [rule] })).isError, undefined);
    assert.deepEqual(muts(), [`DELETE /v2/firewalls/${FW(1)}/rules`]);
    assert.deepEqual(t.mutations()[0]!.body, { inbound_rules: [rule] });
    assert.match(text(await t.call("remove_firewall_rules", { id: FW(2), inbound_rules: [rule] })), /not permitted/);
  });
  test("add_firewall_targets: new Droplets and tags must be permitted, and the firewall must already be ours", async () => {
    t = setup(router, BOTH);
    assert.equal((await t.call("add_firewall_targets", { id: FW(1), droplet_ids: [3] })).isError, undefined); // permitted by name
    assert.match(text(await t.call("add_firewall_targets", { id: FW(1), droplet_ids: [2] })), /Droplet 2 has no permitted tags/);
    assert.match(text(await t.call("add_firewall_targets", { id: FW(1), tags: ["prod"] })), /not permitted: \[prod\]/);
    assert.match(text(await t.call("add_firewall_targets", { id: FW(4), droplet_ids: [1] })), /cannot be verified/); // empty, owner unknown
    assert.match(text(await t.call("add_firewall_targets", { id: FW(2), droplet_ids: [1] })), /not permitted: \[prod\]/); // already reaches production
    assert.deepEqual(muts(), [`POST /v2/firewalls/${FW(1)}/droplets`]);
  });
  test("add_firewall_targets: an empty prefixed firewall can be attached to our Droplets", async () => {
    t = setup(router, BOTH);
    assert.equal((await t.call("add_firewall_targets", { id: FW(3), droplet_ids: [1, 3], tags: ["ai-managed"] })).isError, undefined);
    assert.deepEqual(muts(), [`POST /v2/firewalls/${FW(3)}/droplets`, `POST /v2/firewalls/${FW(3)}/tags`]);
    assert.deepEqual(t.mutations()[0]!.body, { droplet_ids: [1, 3] });
    assert.deepEqual(t.mutations()[1]!.body, { tags: ["ai-managed"] });
  });
  test("add_firewall_targets: if the second call fails, the error says what already happened", async () => {
    t = setup(router, BOTH);
    failTagsPost = true;
    try {
      assert.match(text(await t.call("add_firewall_targets", { id: FW(3), droplet_ids: [1], tags: ["ai-managed"] })), /The Droplets were added, but adding the tags then failed: DigitalOcean API error 500/);
    } finally {
      failTagsPost = false;
    }
  });
  test("remove_firewall_targets: removing the last target of a plain-named firewall is refused (it would become nobody's)", async () => {
    t = setup(router, BOTH);
    assert.match(text(await t.call("remove_firewall_targets", { id: FW(6), droplet_ids: [1] })), /after this change selects no Droplets/);
    assert.equal(t.mutations().length, 0);
    assert.equal((await t.call("remove_firewall_targets", { id: FW(1), droplet_ids: [1] })).isError, undefined); // the tag selector remains
    assert.deepEqual(muts(), [`DELETE /v2/firewalls/${FW(1)}/droplets`]);
    assert.deepEqual(t.mutations()[0]!.body, { droplet_ids: [1] });
  });
  test("remove_firewall_targets: even removing the production Droplet from a mixed firewall is refused (it changes production's exposure)", async () => {
    t = setup(router, BOTH);
    assert.match(text(await t.call("remove_firewall_targets", { id: FW(5), droplet_ids: [2] })), /Droplet 2 has no permitted tags/);
    assert.equal(t.mutations().length, 0);
  });
  test("create_firewall: an empty firewall needs a prefixed name; DigitalOcean's limits are enforced", async () => {
    t = setup(router, BOTH);
    assert.equal((await t.call("create_firewall", { name: "mcp-edge", inbound_rules: [rule] })).isError, undefined);
    assert.deepEqual(t.mutations()[0]!.body, { name: "mcp-edge", inbound_rules: [rule] });
    assert.match(text(await t.call("create_firewall", { name: "edge", inbound_rules: [rule] })), /cannot be verified/);
    assert.match(text(await t.call("create_firewall", { name: "mcp-x", inbound_rules: [rule], droplet_ids: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] })), /Invalid arguments/);
    assert.match(text(await t.call("create_firewall", { name: "mcp-x", inbound_rules: [rule], tags: ["a", "b", "c", "d", "e", "f"] })), /Invalid arguments/);
    assert.equal(t.mutations().length, 1);
  });
  test("protected tags: a firewall that reaches a protected Droplet through a tag is untouchable", async () => {
    t = setup(router, PROT);
    const r = await t.call("add_firewall_rules", { id: FW(1), inbound_rules: [rule] });
    assert.match(text(r), /would reach Droplet 4 through the tag "ai-managed", and that Droplet is protected by the tag "do-not-delete"/);
    assert.match(text(await t.call("create_firewall", { name: "mcp-x", inbound_rules: [rule], tags: ["ai-managed"] })), /protected/);
    assert.match(text(await t.call("delete_firewall", { id: FW(1) })), /protected/);
    assert.equal(t.mutations().length, 0);
  });
  test("protected tags off: no extra Droplet listing is made", async () => {
    t = setup(router, BOTH);
    await t.call("add_firewall_rules", { id: FW(1), inbound_rules: [rule] });
    assert.equal(t.calls.filter(c => c.path.includes("tag_name")).length, 0);
  });
});

describe("snapshots: the source must be permitted, so nothing can be copied out of production", () => {
  test("snapshot_droplet: permitted Droplet, prefixed name", async () => {
    t = setup(router, BOTH);
    assert.equal((await t.call("snapshot_droplet", { id: 1, name: "mcp-before-upgrade" })).isError, undefined);
    assert.deepEqual(muts(), ["POST /v2/droplets/1/actions"]);
    assert.deepEqual(t.mutations()[0]!.body, { type: "snapshot", name: "mcp-before-upgrade" });
  });
  test("snapshot_droplet: the name must carry a permitted prefix, because the snapshot can't be tagged", async () => {
    t = setup(router, BOTH);
    assert.match(text(await t.call("snapshot_droplet", { id: 1, name: "before-upgrade" })), /must start with a permitted prefix: mcp-/);
    t.restore();
    t = setup(router, TAGS);
    assert.match(text(await t.call("snapshot_droplet", { id: 1, name: "mcp-x" })), /this server has none/);
    assert.equal(t.mutations().length, 0);
  });
  test("snapshot_droplet: a production Droplet can't be snapshotted, whatever the snapshot is called", async () => {
    t = setup(router, BOTH);
    assert.match(text(await t.call("snapshot_droplet", { id: 2, name: "mcp-copy-of-prod" })), /Droplet 2 has no permitted tags/);
    assert.equal(t.mutations().length, 0);
    t.restore();
    t = setup(router, PROT); // and with protected tags configured, a protected Droplet is refused even though its name is permitted
    assert.match(text(await t.call("snapshot_droplet", { id: 5, name: "mcp-x" })), /Droplet 5 is protected by the tag "do-not-delete"/);
    assert.equal(t.mutations().length, 0);
  });
  test("snapshot_volume: source permitted, and the snapshot needs a permitted tag or a prefixed name", async () => {
    t = setup(router, BOTH);
    assert.equal((await t.call("snapshot_volume", { id: VOL1, name: "nightly", tags: ["ai-managed"] })).isError, undefined);
    assert.equal((await t.call("snapshot_volume", { id: VOL1, name: "mcp-nightly" })).isError, undefined);
    assert.deepEqual(muts(), [`POST /v2/volumes/${VOL1}/snapshots`, `POST /v2/volumes/${VOL1}/snapshots`]);
    assert.deepEqual(t.mutations()[0]!.body, { name: "nightly", tags: ["ai-managed"] });
    assert.deepEqual(t.mutations()[1]!.body, { name: "mcp-nightly" });
    assert.match(text(await t.call("snapshot_volume", { id: VOL1, name: "nightly" })), /at least one permitted tag/);
    assert.match(text(await t.call("snapshot_volume", { id: VOL1, name: "mcp-n", tags: ["prod"] })), /not permitted: \[prod\]/);
    assert.match(text(await t.call("snapshot_volume", { id: VOL2, name: "mcp-copy", tags: ["ai-managed"] })), /Volume .* has no permitted tags/);
    assert.equal(t.mutations().length, 2);
  });
  test("rebuild_droplet: target permitted, and a numeric image must be permitted too", async () => {
    t = setup(router, BOTH);
    assert.equal((await t.call("rebuild_droplet", { id: 1, image: "ubuntu-24-04-x64" })).isError, undefined);
    assert.equal((await t.call("rebuild_droplet", { id: 1, image: 42 })).isError, undefined); // our snapshot, by name
    assert.deepEqual(t.mutations().map(c => c.body), [{ type: "rebuild", image: "ubuntu-24-04-x64" }, { type: "rebuild", image: 42 }]);
    assert.match(text(await t.call("rebuild_droplet", { id: 1, image: 43 })), /Image 43 has no permitted tags/); //   production's image
    const before = t.calls.length;
    assert.match(text(await t.call("rebuild_droplet", { id: 2, image: 42 })), /Droplet 2 has no permitted tags/); // production's disk
    assert.equal(t.calls.slice(before).filter(c => c.path.startsWith("/v2/images")).length, 0, "the image is not even looked up");
    assert.equal(t.mutations().length, 2);
    t.restore();
    t = setup(router, PROT);
    assert.match(text(await t.call("rebuild_droplet", { id: 1, image: 44 })), /Image 44 is protected by the tag "do-not-delete"/);
    assert.equal(t.mutations().length, 0);
  });
  test("snapshot names are validated", async () => {
    t = setup(router, BOTH);
    for (const name of ["", " mcp-x", "mcp-x ", "mcp/x", "mcp\nx", "x".repeat(256)]) {
      assert.match(text(await t.call("snapshot_droplet", { id: 1, name })), /Invalid arguments/, JSON.stringify(name));
    }
    assert.equal((await t.call("snapshot_droplet", { id: 1, name: "mcp-pre upgrade 2026.12.06_a" })).isError, undefined);
  });
});

describe("protected tags: deny wins over allow", () => {
  test("config: validated, and a tag can't be both permitted and protected", () => {
    assert.deepEqual(loadConfig({ ...TAGS, DO_MCP_PROTECTED_TAGS: " do-not-delete, keep" }).protectedTags, ["do-not-delete", "keep"]);
    assert.throws(() => loadConfig({ ...TAGS, DO_MCP_PROTECTED_TAGS: "ai-managed" }), /can't be both/);
    assert.throws(() => loadConfig({ ...TAGS, DO_MCP_PROTECTED_TAGS: "bad tag" }), /invalid tag/);
    assert.deepEqual(loadConfig(TAGS).protectedTags, []);
  });
  test("a protected resource is refused even when its tag or name is permitted", async () => {
    t = setup(router, PROT);
    assert.match(text(await t.call("delete_droplet", { id: 4 })), /Droplet 4 is protected by the tag "do-not-delete"/); // permitted by tag
    assert.match(text(await t.call("delete_droplet", { id: 5 })), /Droplet 5 is protected/); //                           permitted by name
    assert.match(text(await t.call("delete_snapshot", { id: SNAP })), /protected/);
    assert.match(text(await t.call("attach_volume", { id: VOL1, droplet_id: 4 })), /protected/);
    assert.match(text(await t.call("create_droplet", { name: "mcp-x", region: "nyc3", size: "s-1vcpu-1gb", image: 44 })), /Image 44 is protected/);
    assert.equal(t.mutations().length, 0);
    assert.equal((await t.call("delete_droplet", { id: 1 })).isError, undefined); // an unprotected one still works
  });
  test("without protected tags configured, nothing changes", async () => {
    t = setup(router, BOTH);
    assert.equal((await t.call("delete_droplet", { id: 4 })).isError, undefined);
  });
});

describe("cost ceilings", () => {
  test("config validation", () => {
    assert.deepEqual(loadConfig({ ...TAGS, DO_MCP_ALLOWED_SIZES: "s-1vcpu-512mb-10gb, s-1vcpu-1gb" }).allowedSizes, ["s-1vcpu-512mb-10gb", "s-1vcpu-1gb"]);
    assert.throws(() => loadConfig({ ...TAGS, DO_MCP_ALLOWED_SIZES: "S-1VCPU" }), /invalid size slug/);
    for (const bad of ["0", "16001", "1.5", "abc", "-1", "1e3"]) assert.throws(() => loadConfig({ ...TAGS, DO_MCP_MAX_VOLUME_GB: bad }), /DO_MCP_MAX_VOLUME_GB/, bad);
    assert.equal(loadConfig({ ...TAGS, DO_MCP_MAX_VOLUME_GB: " 100 " }).maxVolumeGb, 100);
    assert.equal(loadConfig(TAGS).maxVolumeGb, undefined);
  });
  test("create_droplet: only allowed sizes, checked before any request", async () => {
    t = setup(router, { ...TAGS, DO_MCP_ALLOWED_SIZES: "s-1vcpu-1gb" });
    const base = { name: "x", region: "nyc3", image: "ubuntu-24-04-x64", tags: ["ai-managed"] };
    assert.match(text(await t.call("create_droplet", { ...base, size: "gpu-h100x8-640gb" })), /size gpu-h100x8-640gb is not allowed here\. Allowed sizes: s-1vcpu-1gb/);
    assert.equal(t.calls.length, 0);
    assert.equal((await t.call("create_droplet", { ...base, size: "s-1vcpu-1gb" })).isError, undefined);
    t.restore();
    t = setup(router, TAGS); // unset: any size
    assert.equal((await t.call("create_droplet", { ...base, size: "gpu-h100x8-640gb" })).isError, undefined);
  });
  test("create_volume: at most DO_MCP_MAX_VOLUME_GB", async () => {
    t = setup(router, { ...TAGS, DO_MCP_MAX_VOLUME_GB: "100" });
    const base = { name: "v", region: "nyc3", tags: ["ai-managed"] };
    assert.match(text(await t.call("create_volume", { ...base, size_gigabytes: 101 })), /101 GiB is over this server's limit of 100 GiB/);
    assert.equal((await t.call("create_volume", { ...base, size_gigabytes: 100 })).isError, undefined);
    assert.equal(t.mutations().length, 1);
  });
  test("get_mutation_policy reports the ceilings and protected tags", async () => {
    t = setup(router, { ...PROT, DO_MCP_ALLOWED_SIZES: "s-1vcpu-1gb", DO_MCP_MAX_VOLUME_GB: "50", DO_MCP_ALLOW_USER_DATA: "false" });
    assert.deepEqual(JSON.parse(text(await t.call("get_mutation_policy", {}))), {
      mutation_tags: ["ai-managed"],
      mutation_name_prefixes: ["mcp-"],
      protected_tags: ["do-not-delete"],
      allowed_droplet_sizes: ["s-1vcpu-1gb"],
      max_volume_gb: 50,
      user_data_allowed: false,
      read_only: false,
    });
    assert.equal(t.calls.length, 0);
  });
});

describe("read tools for the new flows", () => {
  test("get_action, list_sizes, list_regions", async () => {
    t = setup(router, TAGS);
    assert.equal(JSON.parse(text(await t.call("get_action", { id: 7 }))).action.status, "completed");
    await t.call("list_sizes", {});
    await t.call("list_regions", { per_page: 10 });
    assert.deepEqual(t.calls.map(c => c.path), ["/v2/actions/7", "/v2/sizes?page=1&per_page=50", "/v2/regions?page=1&per_page=10"]);
    assert.match(text(await t.call("get_action", { id: "7/../x" })), /Invalid arguments/);
  });
  test("list_images filters", async () => {
    t = setup(router, TAGS);
    await t.call("list_images", { type: "distribution" });
    await t.call("list_images", { private: true, tag_name: "ai-managed" });
    await t.call("list_images", { private: false });
    assert.deepEqual(t.calls.map(c => c.path), [
      "/v2/images?page=1&per_page=50&type=distribution",
      "/v2/images?page=1&per_page=50&private=true&tag_name=ai-managed",
      "/v2/images?page=1&per_page=50",
    ]);
    assert.match(text(await t.call("list_images", { type: "backup" })), /Invalid arguments/);
  });
});

describe("audit log", () => {
  function captureStderr() {
    const lines: string[] = [];
    const orig = console.error;
    console.error = (...a: unknown[]) => void lines.push(a.map(String).join(" "));
    return { lines, restore: () => void (console.error = orig), audit: () => lines.filter(l => l.includes(" audit ")) };
  }
  test("every write attempt leaves exactly one line; reads leave none", async () => {
    const c = captureStderr();
    try {
      t = setup(router, BOTH);
      await t.call("delete_droplet", { id: 1 });
      await t.call("delete_droplet", { id: 2 });
      await t.call("delete_droplet", { id: "1; rm -rf /" });
      await t.call("get_droplet", { id: 1 });
      await t.call("list_droplets", {});
      const a = c.audit();
      assert.equal(a.length, 3);
      assert.match(a[0]!, /^mcp-digitalocean: audit \d{4}-\d\d-\d\dT[\d:.]+Z delete_droplet id=1 -> ok$/);
      assert.match(a[1]!, /delete_droplet id=2 -> refused: Mutation rejected: Droplet 2 has no permitted tags/);
      assert.match(a[2]!, /delete_droplet -> rejected: invalid arguments$/); // the unvalidated value is not echoed
      assert.ok(!a[2]!.includes("rm -rf"));
    } finally {
      c.restore();
    }
  });
  test("user_data, rules and other bodies never reach the log; read-only refusals and API failures do", async () => {
    const c = captureStderr();
    try {
      t = setup(router, BOTH);
      await t.call("create_droplet", { name: "mcp-x", region: "nyc3", size: "s-1vcpu-1gb", image: "ubuntu-24-04-x64", user_data: "#!/bin/sh\necho SECRET-IN-CLOUD-INIT" });
      await t.call("add_firewall_rules", { id: FW(1), inbound_rules: [{ protocol: "tcp", ports: "22", sources: { addresses: ["198.51.100.7/32"] } }] });
      t.restore();
      t = setup(() => ({ status: 500, json: { id: "server_error", message: "boom" } }), BOTH);
      await t.call("delete_droplet", { id: 1 });
      t.restore();
      t = setup(router, { ...BOTH, DO_MCP_READ_ONLY: "true" });
      await t.call("delete_droplet", { id: 1 });
      const all = c.lines.join("\n");
      assert.ok(!all.includes("SECRET-IN-CLOUD-INIT") && !all.includes("198.51.100.7"), all);
      const a = c.audit();
      assert.match(a[0]!, /create_droplet name="mcp-x" image="ubuntu-24-04-x64" size="s-1vcpu-1gb" -> ok/);
      assert.match(a[1]!, /add_firewall_rules id="00000000-0000-0000-0000-000000000001" -> ok/);
      assert.match(a[2]!, /delete_droplet id=1 -> failed: DigitalOcean API error 500/);
      assert.match(a[3]!, /delete_droplet -> refused: read-only mode/);
    } finally {
      c.restore();
    }
  });
});

describe("the real CLI", () => {
  const run = (stdin: string) =>
    new Promise<{ stdout: string; stderr: string }>(resolve => {
      const p = spawn("node", ["--import", "tsx", "src/index.ts"], { env: { ...(process.env as Record<string, string>), DO_MCP_API_TOKEN: "tok", DO_MCP_MUTATION_TAGS: "ai-managed" } });
      let stdout = "", stderr = "";
      p.stdout.on("data", d => (stdout += d));
      p.stderr.on("data", d => (stderr += d));
      p.on("close", () => resolve({ stdout, stderr }));
      p.stdin.end(stdin);
      setTimeout(() => p.kill(), 15_000);
    });
  test("malformed input is reported on stderr, the server keeps answering, and stdout carries only JSON-RPC", async () => {
    const init = '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"t","version":"0"}}}';
    const { stdout, stderr } = await run(`this is not json\n${init}\n`);
    assert.match(stderr, /protocol error/);
    const lines = stdout.trim().split("\n");
    assert.ok(lines.every(l => JSON.parse(l).jsonrpc === "2.0"), stdout);
    assert.equal(JSON.parse(lines.at(-1)!).result.serverInfo.version, "0.5.0");
  });
});
