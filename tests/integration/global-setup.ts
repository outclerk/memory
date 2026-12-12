import { PostgreSqlContainer } from '@testcontainers/postgresql';
import type { TestProject } from 'vitest/node';

const PGVECTOR_IMAGE = 'pgvector/pgvector:pg16';

declare module 'vitest' {
  export interface ProvidedContext {
    /** A database the tests may create other databases from. */
    adminDatabaseUrl: string;
  }
}

/**
 * Gives integration tests a Postgres with pgvector: TEST_DATABASE_URL when
 * set, otherwise a container started here and stopped after the run.
 */
export default async function setup(project: TestProject) {
  const fromEnv = process.env.TEST_DATABASE_URL;
  if (fromEnv) {
    project.provide('adminDatabaseUrl', fromEnv);
    return;
  }
  const container = await new PostgreSqlContainer(PGVECTOR_IMAGE).start();
  project.provide('adminDatabaseUrl', container.getConnectionUri());
  return async () => {
    await container.stop();
  };
}
