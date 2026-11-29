import { drizzle } from "drizzle-orm/netlify-db";
import * as schema from "./schema";

const openDatabase = () => drizzle({ schema });

let cached: ReturnType<typeof openDatabase> | undefined;

export function getDb() {
  if (!cached) cached = openDatabase();
  if (!cached) throw new Error("Database client did not start");
  return cached;
}
