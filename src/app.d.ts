
import type { getDrizzle } from "$lib/server/db/index";

declare global {
  namespace App {
    interface Locals {
      db: import("better-sqlite3").Database;
      drizzle: ReturnType<typeof getDrizzle>;
    }
  }
}

export {};
