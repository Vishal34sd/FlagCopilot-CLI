import axios, { AxiosInstance, AxiosError } from 'axios';
import { z } from 'zod';
import type {
  FlagsmithProject,
  FlagsmithEnvironment,
  FlagsmithFeature,
  FlagsmithFeatureState,
  PaginatedResponse,
} from '../types/index.js';

const EnvironmentSchema = z.object({
  id: z.number(),
  name: z.string(),
  api_key: z.string(),
  project: z.number(),
  minimum_change_request_approvals: z.number().nullable().optional(),
});

const FeatureStateSchema = z.object({
  id: z.number(),
  feature: z.object({
    id: z.number(),
    name: z.string(),
  }).passthrough(),
  enabled: z.boolean(),
  feature_state_value: z.union([z.string(), z.number(), z.boolean(), z.null()]).optional(),
  environment: z.number(),
});

export interface FlagsmithClientOptions {
  apiUrl: string;
  apiToken: string;
}

/**
 * Client for the Flagsmith REST API (v1).
 *
 * Uses the **organisation-level Token** header auth:
 *   `Authorization: Token <api_token>`
 *
 * Docs: https://docs.flagsmith.com/clients/rest#api-explorer
 */
export class FlagsmithService {
  private client: AxiosInstance;
  private apiUrl: string;

  constructor(options: FlagsmithClientOptions) {
    // Normalise: strip trailing slash so we can append paths cleanly
    this.apiUrl = options.apiUrl.replace(/\/+$/, '');

    this.client = axios.create({
      baseURL: this.apiUrl,
      headers: {
        Authorization: `Token ${options.apiToken}`,
        'Content-Type': 'application/json',
      },
      timeout: 30_000,
    });
  }

  // ─── Connection ────────────────────────────────────────

  /** Verify the connection by fetching organisations */
  async verifyConnection(): Promise<{ ok: boolean; message: string }> {
    try {
      const res = await this.client.get('/organisations/');
      if (res.status === 200) {
        const orgs = res.data?.results ?? res.data;
        const count = Array.isArray(orgs) ? orgs.length : 0;
        return {
          ok: true,
          message: `Connected successfully. Found ${count} organisation(s).`,
        };
      }
      return { ok: false, message: `Unexpected status: ${res.status}` };
    } catch (err) {
      return { ok: false, message: this.formatError(err) };
    }
  }

  // ─── Projects ──────────────────────────────────────────

  /** List all projects visible to the token */
  async listProjects(): Promise<FlagsmithProject[]> {
    return this.paginateAll<FlagsmithProject>('/projects/');
  }

  // ─── Environments ──────────────────────────────────────

  /** List environments for a given project */
  async listEnvironments(projectId: number): Promise<FlagsmithEnvironment[]> {
    const envs = await this.paginateAll<FlagsmithEnvironment>(
      `/environments/`,
      { project: projectId }
    );
    const parsed = z.array(EnvironmentSchema).safeParse(envs);
    if (!parsed.success) {
      throw new Error(`Invalid environment payload from Flagsmith API: ${parsed.error.issues[0]?.message ?? 'unexpected shape'}`);
    }
    return envs;
  }

  // ─── Feature Flags ─────────────────────────────────────

  /** List feature flags for a project */
  async listFeatures(projectId: number): Promise<FlagsmithFeature[]> {
    return this.paginateAll<FlagsmithFeature>(
      `/projects/${projectId}/features/`
    );
  }

  /** Get feature states for an environment, trying env API key first, then admin endpoint */
  async getFeatureStatesForEnv(env: FlagsmithEnvironment): Promise<FlagsmithFeatureState[]> {
    if (env.api_key) {
      try {
        return await this.getFeatureStates(env.api_key);
      } catch {
        // Fall back to admin endpoint if env key fails
      }
    }
    return this.getEnvironmentFeatureStates(env.id);
  }

  /** Get feature states for a specific environment (using the env API key) */
  async getFeatureStates(environmentApiKey: string): Promise<FlagsmithFeatureState[]> {
    try {
      const res = await this.client.get('/flags/', {
        headers: {
          'X-Environment-Key': environmentApiKey,
        },
      });
      const items = Array.isArray(res.data) ? res.data : res.data?.results;
      if (!Array.isArray(items)) {
        throw new Error('Unexpected response format from /flags/ endpoint (expected array).');
      }
      const parsed = z.array(FeatureStateSchema).safeParse(items);
      if (!parsed.success) {
        throw new Error(`Invalid feature state payload from /flags/: ${parsed.error.issues[0]?.message ?? 'unexpected shape'}`);
      }
      return items;
    } catch (err) {
      throw new Error(`Failed to fetch feature states: ${this.formatError(err)}`);
    }
  }

  /** Get feature states for an environment by environment ID (admin endpoint) */
  async getEnvironmentFeatureStates(environmentId: number): Promise<FlagsmithFeatureState[]> {
    return this.paginateAll<FlagsmithFeatureState>(
      `/environments/${environmentId}/featurestates/`
    );
  }

  // ─── Pagination helper ─────────────────────────────────

  private async paginateAll<T>(
    endpoint: string,
    params: Record<string, unknown> = {}
  ): Promise<T[]> {
    const all: T[] = [];
    let url: string | null = endpoint;

    while (url) {
      try {
        const res: { data: PaginatedResponse<T> | T[] } = await this.client.get(url, {
          params: url === endpoint ? params : undefined,
        });

        if (Array.isArray(res.data)) {
          all.push(...res.data);
          url = null;
        } else {
          all.push(...(res.data.results ?? []));
          url = res.data.next;
          // next is an absolute URL — handle both absolute and relative
          if (url && !url.startsWith('http')) {
            url = `${this.apiUrl}${url}`;
          } else if (url) {
            // If it's absolute, use it directly but make sure it goes through our client
            const nextUrl = new URL(url);
            url = nextUrl.pathname + nextUrl.search;
          }
        }
      } catch (err) {
        throw new Error(`API request failed for ${endpoint}: ${this.formatError(err)}`);
      }
    }

    return all;
  }

  // ─── Error handling ────────────────────────────────────

  private formatError(err: unknown): string {
    if (err instanceof AxiosError) {
      if (err.response) {
        const status = err.response.status;
        if (status === 401 || status === 403) {
          return `Authentication failed (HTTP ${status}). Check your API token.`;
        }
        if (status === 404) {
          return `Endpoint not found (HTTP 404). Check your API URL.`;
        }
        if (status === 429) {
          return `Rate limit exceeded (HTTP 429). Try again later.`;
        }
        return `HTTP ${status}: ${JSON.stringify(err.response.data).slice(0, 200)}`;
      }
      if (err.code === 'ECONNREFUSED') {
        return `Connection refused. Is your Flagsmith instance running at the configured URL?`;
      }
      if (err.code === 'ENOTFOUND') {
        return `Host not found. Check the API URL.`;
      }
      if (err.code === 'ETIMEDOUT' || err.code === 'ECONNABORTED') {
        return `Connection timed out. Check the API URL and your network.`;
      }
      return err.message;
    }
    if (err instanceof Error) return err.message;
    return String(err);
  }
}
