#!/bin/sh
set -e

echo "Applying Prisma schema to the database..."
npx prisma db push --skip-generate

echo "Seeding database (idempotent — skips if data already exists)..."
node dist/seed/seed.js

echo "Starting API..."
exec node dist/main.js
