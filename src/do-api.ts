export class DoApi {
  private readonly baseUrl = "https://api.digitalocean.com/v2";

  constructor(private readonly token: string) {}

  async get<T>(path: string, params?: Record<string, string | number>): Promise<T> {
    const url = new URL(`${this.baseUrl}${path}`);
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        url.searchParams.set(k, String(v));
      }
    }
    return this.request<T>("GET", url.toString());
  }

  async post<T>(path: string, body?: unknown): Promise<T> {
    return this.request<T>("POST", `${this.baseUrl}${path}`, body);
  }

  async put<T>(path: string, body?: unknown): Promise<T> {
    return this.request<T>("PUT", `${this.baseUrl}${path}`, body);
  }

  async delete(path: string): Promise<void> {
    await this.request<void>("DELETE", `${this.baseUrl}${path}`);
  }

  private async request<T>(method: string, url: string, body?: unknown): Promise<T> {
    const response = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${this.token}`,
        "Content-Type": "application/json",
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

    if (!response.ok) {
      const text = await response.text();
      let message = `DigitalOcean API error ${response.status}`;
      try {
        const json = JSON.parse(text) as { message?: string; id?: string };
        message = json.message ?? json.id ?? text;
      } catch {
        message = text || message;
      }
      throw new Error(message);
    }

    if (response.status === 204) return undefined as T;
    return response.json() as Promise<T>;
  }
}
