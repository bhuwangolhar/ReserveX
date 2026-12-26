/** Tests FLUSH this Redis database, so it must not be database 0, which development uses. */
export function getTestRedisUrl(): string {
  const url = process.env.TEST_REDIS_URL ?? 'redis://localhost:6379/1';
  if (!/\/[1-9]\d*$/.test(url)) {
    throw new Error('TEST_REDIS_URL must end in a database number other than 0, e.g. /1');
  }
  return url;
}
