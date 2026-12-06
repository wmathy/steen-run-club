/**
 * Retired. Production builds use `prisma migrate deploy`.
 * This file remains so an old command fails closed instead of pushing
 * schema changes with --accept-data-loss.
 */
console.error(`
This script no longer pushes the database.

Production and preview builds run: prisma migrate deploy
Local schema sync, if you really need it: npx prisma db push
(without --accept-data-loss)

See README "Database migrations" before the first production deploy
of the migration change.
`);
process.exit(1);
