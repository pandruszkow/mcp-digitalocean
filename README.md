# mcp-digitalocean

MCP server for DigitalOcean with tag-gated mutations. Everything it exposes is readable; changes are only permitted on resources that carry a configured tag, and a new resource can only be created with configured tags.

Databases, Kubernetes, load balancers and VPCs are deliberately **not** supported: their API objects hold credentials or are not taggable, so they cannot be gated reliably.

## Access model

| Resource | Reads | Mutations |
|---|---|---|
| Droplets | yes | create, delete, reboot, power on/off, shutdown (tag-gated) |
| Volumes | yes | create, delete, attach, detach (tag-gated) |
| Snapshots | yes | delete (tag-gated) |
| Firewalls | yes | create, delete (gated on the Droplets they apply to, see below) |
| Domains + DNS records | yes | none (no tag support in DO) |
| SSH keys | yes | none |
| Reserved IPs | yes | none |
| Projects + resources | yes | none |
| Account info | yes | n/a |

### Rules enforced

- **Create:** *every* tag on the new resource must be in `DO_MUTATION_TAGS`. One permitted tag next to a foreign one is refused, because in DigitalOcean tags are selectors (firewalls, load balancers and database trusted sources match on them).
- **Existing resource:** it is fetched first and must carry at least one permitted tag, otherwise the call is refused before anything is changed. Unexpected API responses fail closed.
- **References count too.** A numeric `image` on `create_droplet`, a `snapshot_id` on `create_volume`, and the Droplet in `attach_volume`/`detach_volume` must themselves carry a permitted tag.
- **Firewalls are not taggable in DigitalOcean.** Their `tags` and `droplet_ids` select the Droplets they apply to, so a firewall may only be created or deleted if every tag it selects is permitted and every Droplet it selects carries a permitted tag. A firewall that selects nothing cannot be verified and is refused.
- **Request bodies are built field by field.** Nothing is forwarded from the caller verbatim; unknown arguments are rejected. There is no way to pass `volumes`, `vpc_uuid`, `backup_restore` and the like.
- **Identifiers are validated** (integers, UUIDs, hostnames, fingerprints, IPs) and encoded as single path segments, and the API client refuses any URL that is not exactly `https://api.digitalocean.com/v2/<built path>`. The model cannot steer a request to another endpoint.
- **`user_data`** (cloud-init, i.e. arbitrary code at first boot) is accepted by default. Set `DO_ALLOW_USER_DATA=false` to refuse it.
- **VPC is chosen by the operator** (`DO_VPC_UUID`), not by the model.

## Configuration

| Variable | Required | Description |
|---|---|---|
| `DO_API_TOKEN` | yes | DigitalOcean personal access token (see "Use a scoped token") |
| `DO_MUTATION_TAGS` | yes | Comma-separated tags that permit mutations, e.g. `ai-managed,sandbox`. Letters, digits, `:`, `_`, `-`. **Each tag grants rights on its own**: any resource carrying just one of them can be modified or deleted. |
| `DO_VPC_UUID` | recommended | Every created Droplet is placed in this VPC. If unset, Droplets land in the region's default VPC, which is usually shared with other workloads (a warning is printed at startup). |
| `DO_ALLOW_USER_DATA` | no | Default `true`. Set `false` to make `create_droplet` refuse cloud-init `user_data`. |

## Usage

```json
{
  "mcpServers": {
    "digitalocean": {
      "command": "node",
      "args": ["/path/to/mcp-digitalocean/dist/index.js"],
      "env": {
        "DO_API_TOKEN": "dop_v1_...",
        "DO_MUTATION_TAGS": "ai-managed,sandbox",
        "DO_VPC_UUID": "00000000-0000-0000-0000-000000000000"
      }
    }
  }
}
```

Or keep the token out of the config file and set `DO_API_TOKEN` in your shell environment before starting the MCP client.

## What this does not protect you from

Read this before trusting the gate with anything you care about.

- **A tagged Droplet is a foothold.** It has internet egress and network access to whatever its VPC can reach. Without `DO_VPC_UUID` that may include production. Use a dedicated VPC and keep real workloads firewalled from it.
- **Tags are only as trustworthy as your account.** Anyone or anything with DigitalOcean access can tag a production resource `ai-managed`, and it becomes deletable here. Treat the permitted tags as privileged.
- **Prompt injection.** Droplet names, volume descriptions, DNS TXT records and so on flow into the model's context and can carry instructions. The gate limits what injected instructions can do; it does not stop them being read.
- **Reads are not redacted.** Responses are returned as DigitalOcean sends them. The supported resources do not carry credentials, but the account email and SSH public keys are visible to the model.
- **Defence in depth belongs in the token.** The gate is application-level. If the process is compromised, the token's scopes are the only limit.

### Use a scoped token

Create a custom-scope token and grant only what you use. Scope names below come from DigitalOcean's OpenAPI spec; verify them against the token UI. DigitalOcean scopes cannot be restricted per tag.

- Read: `account:read`, `droplet:read`, `block_storage:read`, `snapshot:read`, `block_storage_snapshot:read`, `image:read`, `firewall:read`, `domain:read`, `ssh_key:read`, `reserved_ip:read`, `project:read`, `tag:read`
- Write (grant only what you need): `droplet:create`, `droplet:delete`, `droplet:update` (power actions), `block_storage:create`, `block_storage:delete`, `block_storage_action:create` (attach/detach), `snapshot:delete`, `image:delete`, `firewall:create`, `firewall:delete`, `tag:create` (applying tags on create)

Do **not** grant database, Kubernetes, load balancer, VPC or app scopes; no tool needs them, and leaving them out means a bug cannot reach them.

## Build and test

```
npm install
npm run build   # compile to dist/
npm test        # security regression tests (mocked DigitalOcean API, no network)
npm run check   # typecheck src and tests
```

## Development

```
DO_API_TOKEN=... DO_MUTATION_TAGS=ai-managed npm run dev
```
