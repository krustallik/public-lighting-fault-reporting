/** Setup truncates every table, so it runs only against the one database made for these tests on this machine. */
export function assertDisposableDatabase(env: NodeJS.ProcessEnv): void {
  if (
    env.NODE_ENV !== 'test' ||
    env.E2E_ALLOW_DB_RESET !== 'true' ||
    env.DB_HOST !== '127.0.0.1' ||
    env.DB_NAME !== 'lighting_e2e_test' ||
    !env.DB_USER ||
    !env.DB_PASSWORD
  ) {
    throw new Error('Refusing an E2E database operation outside the disposable local database.');
  }
}
