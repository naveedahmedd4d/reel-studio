import { getDb } from "../db/client";
import { makeExtHandler } from "./guard";
import { dbAuthenticate } from "./store";

/** The wrapper every `/api/ext/*` route uses: bearer token from the database, CORS for extensions. */
export const handleExt = makeExtHandler((token) => dbAuthenticate(getDb().db)(token));
