import fs from "node:fs";
import path from "node:path";

// Keep SQLite for zero-config local dev/CI, and automatically switch to Postgres
// when DATABASE_URL is a postgres:// or postgresql:// connection string (e.g. Vercel + Neon/Supabase).
const dbUrl = process.env.DATABASE_URL || "";
const isPostgres = /^postgres(ql)?:\/\//i.test(dbUrl);

const schemaPath = path.resolve("prisma/schema.prisma");
const postgresSchemaPath = path.resolve("prisma/schema.postgres.prisma");

if (isPostgres && fs.existsSync(postgresSchemaPath)) {
  const pgContent = fs.readFileSync(postgresSchemaPath, "utf-8");
  fs.writeFileSync(schemaPath, pgContent);
  console.log("[prepare-prisma] Configured Prisma schema for PostgreSQL.");
} else {
  const current = fs.readFileSync(schemaPath, "utf-8");
  if (current.includes('provider = "postgresql"')) {
    fs.writeFileSync(schemaPath, current.replace('provider = "postgresql"', 'provider = "sqlite"'));
    console.log("[prepare-prisma] Configured Prisma schema for SQLite.");
  } else {
    console.log("[prepare-prisma] Using SQLite Prisma schema.");
  }
}
