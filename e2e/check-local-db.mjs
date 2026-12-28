/* global process, URL */
// The smoke test seeds and books seats, so it must never run against a hosted database.
try {
  process.loadEnvFile('.env');
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

for (const name of ['DATABASE_URL', 'DATABASE_DIRECT_URL']) {
  const value = process.env[name];
  if (value && !LOCAL_HOSTS.has(new URL(value).hostname)) {
    process.stderr.write(`${name} is not a local database. The smoke test will not run.\n`);
    process.exit(1);
  }
}
