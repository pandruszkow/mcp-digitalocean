import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import { ok, err, type ToolContext, type ToolResult } from "./types.js";
import { validateCreateTags, assertMutationAllowed } from "../tag-guard.js";

export const tools: Tool[] = [
  {
    name: "list_kubernetes_clusters",
    description: "List all Kubernetes clusters",
    inputSchema: {
      type: "object",
      properties: {
        page: { type: "integer", default: 1 },
        per_page: { type: "integer", default: 50, maximum: 200 },
      },
    },
  },
  {
    name: "get_kubernetes_cluster",
    description: "Get details for a Kubernetes cluster",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Cluster ID (UUID)" },
      },
      required: ["id"],
    },
  },
  {
    name: "create_kubernetes_cluster",
    description: "Create a Kubernetes cluster. The tags array must include at least one permitted mutation tag.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string" },
        region: { type: "string", description: "Region slug" },
        version: { type: "string", description: "Kubernetes version slug, e.g. 1.31.1-do.4" },
        node_pools: {
          type: "array",
          items: {
            type: "object",
            properties: {
              name: { type: "string" },
              size: { type: "string", description: "Node size slug" },
              count: { type: "integer" },
              tags: { type: "array", items: { type: "string" } },
            },
            required: ["name", "size", "count"],
          },
        },
        tags: { type: "array", items: { type: "string" }, description: "Must include at least one permitted mutation tag" },
        vpc_uuid: { type: "string" },
        auto_upgrade: { type: "boolean", default: false },
      },
      required: ["name", "region", "version", "node_pools", "tags"],
    },
  },
  {
    name: "delete_kubernetes_cluster",
    description: "Delete a Kubernetes cluster. It must carry at least one permitted mutation tag.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Cluster ID (UUID)" },
        destroy_associated_resources: {
          type: "boolean",
          default: false,
          description: "Also destroy associated load balancers, volumes, and volume snapshots",
        },
      },
      required: ["id"],
    },
  },
  {
    name: "list_kubernetes_node_pools",
    description: "List node pools for a Kubernetes cluster",
    inputSchema: {
      type: "object",
      properties: {
        cluster_id: { type: "string", description: "Cluster ID (UUID)" },
      },
      required: ["cluster_id"],
    },
  },
  {
    name: "get_kubernetes_node_pool",
    description: "Get details for a specific node pool",
    inputSchema: {
      type: "object",
      properties: {
        cluster_id: { type: "string", description: "Cluster ID (UUID)" },
        pool_id: { type: "string", description: "Node pool ID (UUID)" },
      },
      required: ["cluster_id", "pool_id"],
    },
  },
];

type ClusterResp = { kubernetes_cluster: { tags: string[] } };

export async function handle(name: string, args: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult | null> {
  try {
    switch (name) {
      case "list_kubernetes_clusters":
        return ok(await ctx.api.get("/kubernetes/clusters", {
          page: (args.page as number) ?? 1,
          per_page: (args.per_page as number) ?? 50,
        }));

      case "get_kubernetes_cluster":
        return ok(await ctx.api.get(`/kubernetes/clusters/${args.id}`));

      case "create_kubernetes_cluster":
        validateCreateTags(args.tags as string[], ctx.config.mutationAllowedTags);
        return ok(await ctx.api.post("/kubernetes/clusters", args));

      case "delete_kubernetes_cluster": {
        const { kubernetes_cluster } = await ctx.api.get<ClusterResp>(`/kubernetes/clusters/${args.id}`);
        assertMutationAllowed(kubernetes_cluster.tags ?? [], ctx.config.mutationAllowedTags, `Kubernetes cluster ${args.id}`);
        const path = args.destroy_associated_resources
          ? `/kubernetes/clusters/${args.id}/destroy_with_associated_resources/dangerous`
          : `/kubernetes/clusters/${args.id}`;
        await ctx.api.delete(path);
        return ok({ deleted: true, id: args.id });
      }

      case "list_kubernetes_node_pools":
        return ok(await ctx.api.get(`/kubernetes/clusters/${args.cluster_id}/node_pools`));

      case "get_kubernetes_node_pool":
        return ok(await ctx.api.get(`/kubernetes/clusters/${args.cluster_id}/node_pools/${args.pool_id}`));

      default:
        return null;
    }
  } catch (e) {
    return err(String(e));
  }
}
