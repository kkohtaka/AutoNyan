// Firestore collections, each written by one stage and read by others.
export const EXTRACTED_TEXTS_COLLECTION = 'extracted_texts';
// Records which (fileId, modifiedTime) pairs the scanner has already published
// downstream, so a scheduled scan does not re-run the billable per-file
// pipeline for every unchanged file on every tick.
export const SCANNED_FILES_COLLECTION = 'scanned_files';
export const CALENDAR_EVENTS_COLLECTION = 'calendar_events';

/**
 * Firestore database the function reads and writes
 * @returns FIRESTORE_DATABASE_ID, or the project's default database
 */
export function getFirestoreDatabaseId(): string {
  return process.env.FIRESTORE_DATABASE_ID || '(default)';
}

/**
 * The deployment is misconfigured: a variable is missing or unusable
 *
 * Deliberately not a permanent error, so the event is retried rather than
 * dropped: see the Environment Variables Pattern in CLAUDE.md.
 */
export class ConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigurationError';
  }
}

/**
 * Read an environment variable the function cannot run without
 * @param name Variable name
 * @returns The variable's value
 */
export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new ConfigurationError(
      `Missing required environment variable: ${name}`
    );
  }
  return value;
}

/**
 * Read several required environment variables, reporting them together
 * @param names Variable names
 * @returns The values, keyed by name
 */
export function requireEnvs<N extends string>(
  ...names: N[]
): Record<N, string> {
  const values = {} as Record<N, string>;
  for (const name of names) {
    const value = process.env[name];
    if (!value) {
      throw new ConfigurationError(
        `Missing required environment variables: ${names.join(' or ')}`
      );
    }
    values[name] = value;
  }
  return values;
}

/**
 * Deployment environment name (staging or production)
 * @returns ENVIRONMENT
 */
export function requireEnvironment(): string {
  const environment = process.env.ENVIRONMENT;
  if (!environment) {
    throw new ConfigurationError(
      'ENVIRONMENT environment variable is required but not set'
    );
  }
  return environment;
}
