import "server-only";

// Compatibility re-export. All Redis clients are created in the role-specific
// factories under server/redis/connection.
export { redis } from "../redis/connection";
