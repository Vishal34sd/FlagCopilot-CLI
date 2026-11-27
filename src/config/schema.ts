import { z } from 'zod';

/** Zod schema for the FlagPilot configuration file */
export const ConfigSchema = z.object({
  flagsmith: z.object({
    apiUrl: z
      .string()
      .url('Must be a valid URL')
      .describe('Flagsmith API base URL'),
    apiToken: z
      .string()
      .min(1, 'API token is required')
      .describe('Flagsmith API token (use env var FLAGSMITH_API_TOKEN)'),
    projectId: z.number().int().positive().optional()
      .describe('Flagsmith project ID'),
    environmentId: z.number().int().positive().optional()
      .describe('Flagsmith environment ID'),
  }),
  scan: z.object({
    rootDir: z
      .string()
      .default('.')
      .describe('Root directory to scan'),
    extensions: z
      .array(z.string())
      .default(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs'])
      .describe('File extensions to scan'),
    ignoreDirs: z
      .array(z.string())
      .default(['node_modules', '.git', 'dist', 'build', 'coverage', '.next', '.nuxt', '__pycache__'])
      .describe('Directories to skip'),
    ignorePatterns: z
      .array(z.string())
      .default([])
      .describe('Glob patterns to ignore'),
  }),
  risk: z.object({
    potentiallyUnreferenced: z.number().int().min(0).max(100).default(30)
      .describe('Risk points for potentially unreferenced flags'),
    environmentDrift: z.number().int().min(0).max(100).default(25)
      .describe('Risk points for environment drift'),
    missingRemote: z.number().int().min(0).max(100).default(35)
      .describe('Risk points for flags missing from Flagsmith'),
    missingDescription: z.number().int().min(0).max(100).default(10)
      .describe('Risk points for flags without descriptions'),
  }),
  ci: z.object({
    failOnRiskScore: z.number().int().min(0).max(100).default(70)
      .describe('CI fails if overall risk score exceeds this'),
    failOnDrift: z.boolean().default(false)
      .describe('CI fails if environment drift is detected'),
    failOnMissingRemote: z.boolean().default(false)
      .describe('CI fails if code references flags missing from Flagsmith'),
  }),
});

/** Schema for the stored config file (tokens can be empty placeholder) */
export const StoredConfigSchema = ConfigSchema.extend({
  flagsmith: ConfigSchema.shape.flagsmith.extend({
    apiToken: z.string().default(''),
  }),
});

export type ValidatedConfig = z.infer<typeof ConfigSchema>;
export type StoredConfig = z.infer<typeof StoredConfigSchema>;
