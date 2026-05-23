export function getRequiredPostgresUrl() {
  const databaseUrl = process.env.DATABASE_URL;

  if (!databaseUrl) {
    throw new Error("DATABASE_URL is missing. Add a hosted PostgreSQL connection string to .env.");
  }

  if (databaseUrl.startsWith("prisma+postgres://localhost")) {
    throw new Error(
      "DATABASE_URL still points to local Prisma Postgres. Replace it with a hosted PostgreSQL URL such as postgresql://USER:PASSWORD@HOST:5432/DATABASE?schema=public.",
    );
  }

  if (!databaseUrl.startsWith("postgresql://") && !databaseUrl.startsWith("postgres://")) {
    throw new Error("DATABASE_URL must be a PostgreSQL URL starting with postgresql:// or postgres://.");
  }

  return databaseUrl;
}
