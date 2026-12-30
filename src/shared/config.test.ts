import {
  ConfigurationError,
  getFirestoreDatabaseId,
  isPermanentError,
  requireEnv,
  requireEnvironment,
  requireEnvs,
  ValidationError,
} from './index';

describe('config', () => {
  const saved = { ...process.env };

  afterEach(() => {
    process.env = { ...saved };
  });

  describe('getFirestoreDatabaseId', () => {
    it('returns FIRESTORE_DATABASE_ID when set', () => {
      process.env.FIRESTORE_DATABASE_ID = 'my-db';
      expect(getFirestoreDatabaseId()).toBe('my-db');
    });

    it('falls back to the default database', () => {
      delete process.env.FIRESTORE_DATABASE_ID;
      expect(getFirestoreDatabaseId()).toBe('(default)');
    });
  });

  describe('requireEnv', () => {
    it('returns the value', () => {
      process.env.MY_VAR = 'value';
      expect(requireEnv('MY_VAR')).toBe('value');
    });

    it.each([undefined, ''])(
      'throws a retried ConfigurationError when the value is %p',
      (value) => {
        if (value === undefined) {
          delete process.env.MY_VAR;
        } else {
          process.env.MY_VAR = value;
        }
        let thrown: unknown;
        try {
          requireEnv('MY_VAR');
        } catch (error) {
          thrown = error;
        }
        expect(thrown).toBeInstanceOf(ConfigurationError);
        expect(thrown).not.toBeInstanceOf(ValidationError);
        expect(isPermanentError(thrown)).toBe(false);
        expect((thrown as Error).message).toBe(
          'Missing required environment variable: MY_VAR'
        );
      }
    );
  });

  describe('requireEnvs', () => {
    it('returns every value keyed by name', () => {
      process.env.VAR_A = 'a';
      process.env.VAR_B = 'b';
      expect(requireEnvs('VAR_A', 'VAR_B')).toEqual({ VAR_A: 'a', VAR_B: 'b' });
    });

    it('names all the variables when any is missing', () => {
      process.env.VAR_A = 'a';
      delete process.env.VAR_B;
      expect(() => requireEnvs('VAR_A', 'VAR_B')).toThrow(
        new ConfigurationError(
          'Missing required environment variables: VAR_A or VAR_B'
        )
      );
    });
  });

  describe('requireEnvironment', () => {
    it('returns ENVIRONMENT', () => {
      process.env.ENVIRONMENT = 'staging';
      expect(requireEnvironment()).toBe('staging');
    });

    it('throws when ENVIRONMENT is unset', () => {
      delete process.env.ENVIRONMENT;
      expect(() => requireEnvironment()).toThrow(
        new ConfigurationError(
          'ENVIRONMENT environment variable is required but not set'
        )
      );
    });
  });
});
