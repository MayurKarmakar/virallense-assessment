import pg from "pg";
import type { TestProject } from "vitest/node";
import { createDb } from "../../src/db/client.ts";
import { runMigrations } from "../../src/db/migrate.ts";

declare module "vitest" {
  export interface ProvidedContext {
    databaseUrl: string;
  }
}

/** Creates a fresh `<db>_test` database on the server in TEST_DATABASE_URL and migrates it. */
export default async function setup(project: TestProject) {
  const admin = new URL(
    process.env["TEST_DATABASE_URL"] ?? "postgres://docchat:docchat@localhost:5433/docchat",
  );
  const testDb = `${admin.pathname.slice(1)}_test`;
  const client = new pg.Client({ connectionString: admin.toString() });
  await client.connect();
  await client.query(`DROP DATABASE IF EXISTS "${testDb}" WITH (FORCE)`);
  await client.query(`CREATE DATABASE "${testDb}"`);
  await client.end();

  const url = new URL(admin);
  url.pathname = `/${testDb}`;
  const { db, pool } = createDb(url.toString(), 2);
  await runMigrations(db);
  await pool.end();
  project.provide("databaseUrl", url.toString());
}
