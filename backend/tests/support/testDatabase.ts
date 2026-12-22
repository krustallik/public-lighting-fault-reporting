/**
 * The database suites create and delete rows, so they run only against a database made for them on this machine.
 * CI sets DATABASE_TESTS; without it they are skipped.
 */
export const databaseTestsEnabled = process.env.DATABASE_TESTS === 'true';

if (databaseTestsEnabled && (process.env.DB_HOST !== '127.0.0.1' || !process.env.DB_NAME?.endsWith('_test'))) {
  throw new Error('DATABASE_TESTS needs DB_HOST=127.0.0.1 and a DB_NAME that ends with _test.');
}
