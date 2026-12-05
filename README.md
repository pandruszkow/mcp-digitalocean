# mcp-digitalocean
MCP server for DigitalOcean where the model can only change things that carry a tag you choose. Everything is readable.

## Motivation
A full-access DigitalOcean token is too much to hand to an LLM. This server puts a tag in front of every write: the model can create resources only with your tags, and can change or delete only resources that already carry one. Reads are unrestricted.

Databases, Kubernetes, load balancers and VPCs are not supported. Their API objects either hold credentials or can't be tagged, and I couldn't gate them reliably. Earlier versions had them; the git history shows why they went.

## Installation
There isn't one. `npm exec` fetches the repo from GitHub, compiles it and runs it, so the MCP client config below is all you need. It wants Node 20 or newer (I've only tested 22) and `git` on your `PATH`.

## Configuration
| Variable | Required | Description |
|---|---|---|
| `DO_MCP_API_TOKEN` | yes | DigitalOcean personal access token. Use a scoped one, see below. |
| `DO_MCP_MUTATION_TAGS` | one of the two, unless read-only | Comma-separated tags the model may mutate, e.g. `ai-managed,sandbox`. Letters, digits, `:`, `_` and `-`. Matched exactly, case-sensitively. Each tag grants rights on its own: a resource carrying only `sandbox` is just as deletable as one carrying both. |
| `DO_MCP_MUTATION_NAME_PREFIXES` | one of the two, unless read-only | Comma-separated name prefixes the model may mutate, e.g. `mcp-,AI.Dev.`, for resources you can't tag from the web console. Matched case-insensitively at the start of the name, 3 to 63 characters of letters, digits, `.`, `_` and `-`. Independent of the tags: a resource is permitted if **either** matches. |
| `DO_MCP_VPC_UUID` | no, but set it | Every created Droplet goes into this VPC and the model can't pick another. If unset, Droplets land in the region's default VPC, which is usually shared with your other workloads. A warning is printed at startup. |
| `DO_MCP_ALLOW_USER_DATA` | no | Defaults to `true`. Set `false` to make `create_droplet` refuse cloud-init `user_data`. |
| `DO_MCP_READ_ONLY` | no | Same as `--read-only`, see below. |

## Usage
```json
{
  "mcpServers": {
    "digitalocean": {
      "command": "npm",
      "args": ["exec", "-y", "--", "git+https://github.com/pandruszkow/mcp-digitalocean.git"],
      "env": {
        "DO_MCP_API_TOKEN": "dop_v1_...",
        "DO_MCP_MUTATION_TAGS": "ai-managed,sandbox",
        "DO_MCP_MUTATION_NAME_PREFIXES": "mcp-,AI.Dev.",
        "DO_MCP_VPC_UUID": "00000000-0000-0000-0000-000000000000"
      }
    }
  }
}
```

The tags (`ai-managed`, `sandbox`) and name prefixes (`mcp-`, `AI.Dev.`) above are the ones I use, so swap in your own. Nothing is permitted by default: with neither variable set the server refuses to start, unless it's read-only.

The first start is slow because it clones and compiles; npm caches the result. This runs whatever is on `main`, with your DigitalOcean token in its environment. To freeze it, pin a commit: `git+https://github.com/pandruszkow/mcp-digitalocean.git#<commit>`.

It's `npm exec` and not `npx` on purpose. On npm 9 and 10.0 (Debian packages 9.2), `npx` can't build a git package: it exits after a few seconds without printing anything, so your MCP client just reports the server closing. `npm exec` works on every npm I tried.

Or leave `DO_MCP_API_TOKEN` out of the config and export it in the shell that starts your MCP client.

## Read-only mode
Read/write is the default. Pass `--read-only` and the server lists only the 21 read tools. The 13 that change something aren't just hidden: calling one anyway is refused before any request is made. Neither `DO_MCP_MUTATION_TAGS` nor `DO_MCP_MUTATION_NAME_PREFIXES` is needed in this mode.

```json
"args": ["exec", "-y", "--", "git+https://github.com/pandruszkow/mcp-digitalocean.git", "--read-only"]
```

`DO_MCP_READ_ONLY=true` does the same, and `--read-only` wins over `DO_MCP_READ_ONLY=false`. The env var is parsed the way GitHub's MCP server parses its read-only switch: empty, `false`, `0`, `no`, `off`, `n` and `f` mean off, anything else means on, so a typo fails towards read-only. Unknown arguments are an error, so `--readonly` isn't silently ignored.

GitHub's remote server does this with an `X-MCP-Readonly` request header. A header needs an HTTP transport and this server only speaks stdio, so the argument and the env var are the local equivalent (GitHub's own local server uses `--read-only` and `GITHUB_READ_ONLY`). Every tool also carries the MCP `readOnlyHint` annotation for clients that use it. That is only a hint. The enforcement is the filtering above.

## What it can do
| Resource | Reads | Writes |
|---|---|---|
| Droplets | yes | create, delete, reboot, power on/off, shutdown |
| Volumes | yes | create, delete, attach, detach |
| Snapshots | yes | delete |
| Firewalls | yes | create, delete |
| Domains and DNS records | yes | none |
| SSH keys | yes | none |
| Reserved IPs | yes | none |
| Projects and their resources | yes | none |
| Account | yes | none |
| This server's own policy | `get_mutation_policy` | none |

Domains, SSH keys, reserved IPs and projects can't be tagged in DigitalOcean, so there is nothing to gate on and no write tools for them.

## How the gate works
An agent can ask what it may touch with `get_mutation_policy`. It returns the permitted tags and the permitted name prefixes as two separate lists, plus whether the server is read-only, and it makes no DigitalOcean call. It's a read tool, so it's there in `--read-only` mode too. With the config above it answers:

```json
{
  "mutation_tags": ["ai-managed", "sandbox"],
  "mutation_name_prefixes": ["mcp-", "AI.Dev."],
  "read_only": false
}
```

**Creating.** The new resource needs a permitted tag, or a name that starts with a permitted prefix. Every tag you pass must be in `DO_MCP_MUTATION_TAGS`, and that holds even when the name matches a prefix: in DigitalOcean tags are selectors (firewalls and load balancers pick their targets by tag), so a stray `prod` tag would pull the new resource into production's groups. A prefix lets you skip tagging. It never lets in a foreign tag.

**Changing or deleting.** The resource is fetched first and must carry a permitted tag **or** have a name starting with a permitted prefix. Tags and prefixes are separate lists and either one is enough. If the response looks wrong the call fails rather than proceeding.

**Things a request points at count too.** A numeric `image` on `create_droplet`, a `snapshot_id` on `create_volume`, and the Droplet in `attach_volume`/`detach_volume` must each pass that same test. For attach and detach both sides are checked before anything is sent.

**Firewalls are not taggable.** A firewall's `tags` and `droplet_ids` choose the Droplets it applies to. So a firewall can only be created or deleted if every tag it selects is permitted and every Droplet it selects passes the test above (by tag or by name). The firewall's own name counts for nothing: one called `mcp-fw` that applies to production is still refused. One that selects nothing can't be verified and is refused.

**Bodies are built field by field.** Nothing from the model is forwarded as-is, and unknown arguments are rejected, so `volumes`, `vpc_uuid` and friends can't be smuggled into a create. Identifiers are validated (integers, UUIDs, hostnames, fingerprints, IPs) and encoded as a single path segment, and the API client refuses any URL that isn't exactly `https://api.digitalocean.com/v2` plus the path it built.

## Security
This is an application-level gate, not a sandbox. If this process or its token is compromised, the token's scopes are all that limits the damage.

* A tagged Droplet is a foothold. It has internet access and can reach whatever its VPC reaches, and `user_data` is allowed by default, so the model can run code on it. Use a dedicated VPC and keep real workloads firewalled from it.
* The permitted tags and prefixes are only as trustworthy as your account. Anyone or anything with DigitalOcean access can tag a production resource `ai-managed`, or rename it `mcp-prod`, and it becomes deletable here. Keep prefixes specific: a prefix like `web-` would put every matching resource in reach. Names aren't unique in DigitalOcean, which doesn't matter here because every call is by ID.
* Droplet names, volume descriptions, DNS TXT records and so on end up in the model's context and can carry prompt injection. The gate limits what injected instructions can do. It doesn't stop them being read.
* Reads are not redacted. The account email and SSH public keys are visible to the model.

### Token scopes
Create a custom-scope token and grant only what you use. DigitalOcean scopes can't be limited per tag. The names below come from DigitalOcean's OpenAPI spec, not from removing scopes one at a time, so treat them as a starting point.

* Read: `account:read`, `droplet:read`, `block_storage:read`, `snapshot:read`, `block_storage_snapshot:read`, `image:read`, `firewall:read`, `domain:read`, `ssh_key:read`, `reserved_ip:read`, `project:read`, `tag:read`
* Write, only what you need: `droplet:create`, `droplet:delete`, `droplet:update` (power actions), `block_storage:create`, `block_storage:delete`, `block_storage_action:create` (attach/detach), `snapshot:delete`, `image:delete`, `firewall:create`, `firewall:delete`, `tag:create` (applying tags on create)

Don't grant database, Kubernetes, load balancer, VPC or app scopes. Nothing here needs them.

## Development
```sh
git clone https://github.com/pandruszkow/mcp-digitalocean.git
cd mcp-digitalocean
npm install    # also compiles to dist/, via the prepare script
DO_MCP_API_TOKEN=... DO_MCP_MUTATION_TAGS=ai-managed npm run dev
```

To point an MCP client at your clone instead of GitHub, use `"command": "node"` and `"args": ["/absolute/path/to/mcp-digitalocean/dist/index.js"]`.

## Tests
```sh
npm test          # 117 offline tests: a mocked API, plus the real CLI run over stdio
npm run check     # typecheck src and tests
```

### Live tests
`test/live/` runs the real server over stdio against a real account. Use a throwaway account or project.

```sh
# read/write, like the server's default: creates droplets, volumes and snapshots, which cost money
DO_MCP_API_TOKEN=... npm run test:live

# starts the server with --read-only: reads, plus a check that no write tool is exposed. Creates nothing.
DO_MCP_API_TOKEN=... npm run test:live -- --read-only
```

Everything it creates is named `mcpdo-*` or tagged `mcpdo-*`, and is written to `.live-ledger.json` as it appears. It never mutates a resource it didn't create: the gate tests use "victim" resources it makes itself, tagged with a tag the server isn't configured for. Anything it can't exercise (missing scope, rate limit, `--read-only`) is reported as SKIP with a reason instead of passing quietly.

```sh
npm run live:manifest   # list what the ledger says is left, with delete commands
npm run live:cleanup    # delete it (needs delete scopes)
```

`LIVE_REGION`, `LIVE_SIZE`, `LIVE_IMAGE` and `LIVE_LEDGER` override the defaults.

## Not verified
I tested this live with a limited-scope key on Linux. Reads, tagged creates, volume attach/detach and the refusals worked. This is what I couldn't check:

- [ ] **Firewall create and delete actually succeeding.** The key had no firewall scope. That includes whether DigitalOcean accepts the rule shape I send, and the assumption the gate rests on: that a firewall's `tags` and `droplet_ids` select the Droplets it applies to. I'm about 90% sure from the API docs and the control panel. If that's wrong, the firewall gate is wrong.
- [ ] `list_firewalls`, `get_firewall`, `list_reserved_ips`, `get_reserved_ip` returning data. I only saw the 403 passed through.
- [ ] `reboot_droplet`, `power_on_droplet`, `power_off_droplet` completing. The key lacked `droplet:update`, so DigitalOcean answered 403 after the gate had allowed the call. `shutdown_droplet` was never called.
- [ ] Any real delete (`delete_droplet`, `delete_volume`, `delete_snapshot`, `delete_firewall`). Same story: gate passed, 403 from DigitalOcean.
- [ ] Refusals against real snapshots carrying a foreign tag (create a volume from one, delete one). DigitalOcean rate-limited snapshot creation. The unit tests cover it.
- [ ] A numeric `image` that does carry a permitted tag. I only ran the refusal, with a public image.
- [ ] `user_data` running on the Droplet. The API accepted it. I didn't log in to see whether cloud-init ran it.
- [ ] Pinning a dedicated VPC. The key couldn't create one, so I pinned the region's default VPC. That shows the pin is sent and honoured, not that it moves a Droplet anywhere.
- [ ] Optional arguments: `ssh_keys`, `backups`, `ipv6`, `monitoring: true`, `filesystem_type: xfs`, the `region`/`name` filters on `list_volumes`, `tag_name` on `list_droplets`, `get_project` with a UUID (only `default` was tried), and the results of pagination past page 1.
- [ ] The scope list above. A key with `droplet:create`, `droplet:read`, the block storage scopes, `snapshot:read`, `image:read`, `tag:create`, `project:*`, `domain:read` and `ssh_key:read` worked for what I exercised. I don't know that each of those is strictly needed.
- [ ] Anything other than Linux, Node 22 and the MCP SDK's own client. Not tried in Claude Desktop, Claude Code, Cursor, Windows or macOS. Node 20 is claimed in `package.json` and untested.
- [ ] Real failures. Timeouts, oversized responses, redirects, 5xx and 429 from the server's own calls are only covered by mocks.
- [ ] The default (read/write) mode of `npm run test:live`. I rewrote the harness in TypeScript after the live runs above, and against a real account I have only run its `--read-only` mode.
- [ ] Name-prefix gating against a real account. It's covered by offline tests only, and I haven't checked which names the DigitalOcean API returns for images, snapshots and firewalls.
- [ ] Starting through `npm exec` inside a real MCP client. From the real GitHub URL it cloned, compiled and ran on npm 9.2.0 and 10.9.9 (Linux, Node 22), and a handshake over stdio listed the right tools. The `npx` form fails silently on npm 9.2.0, which is what a real Claude Desktop setup was running. I haven't seen the `npm exec` form work inside Claude Desktop, on a real Node 20, or with Debian's patched npm.
- [ ] How real MCP clients treat `--read-only` and the `readOnlyHint` annotations. I only used the SDK's own client.

## Future improvements
- [ ] Close the gaps above with a fully scoped throwaway token
- [ ] Make `DO_MCP_VPC_UUID` required instead of recommended
- [ ] `project_id` on create, so test resources land in a project rather than the default one
- [ ] A tool to snapshot a permitted volume or Droplet
- [ ] CI for `npm test` and `npm run check`

## Licence
CC0 1.0, see `LICENSE`.
