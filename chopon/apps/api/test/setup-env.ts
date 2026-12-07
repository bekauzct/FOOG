// Loaded before every test file. Points tests to the dedicated test database.
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgresql://chopon:chopon@127.0.0.1:5432/chopon_test?schema=public';
process.env.REDIS_URL = process.env.TEST_REDIS_URL ?? 'redis://127.0.0.1:6380/1';
process.env.JWT_SECRET = process.env.JWT_SECRET ?? 'test-secret-test-secret-test-secret-00';
process.env.AUTH_DEV_LOGIN = 'true';
