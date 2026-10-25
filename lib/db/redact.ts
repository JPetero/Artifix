/**
 * Masks MongoDB credentials in a message before it is printed. The driver
 * quotes the whole connection string in some parse errors ("Protocol and host
 * list are required in …"), password included, so a driver message is never
 * safe to log as is (decision 8.4). Pure, so scripts and tests can import it.
 */

const MONGO_USERINFO = /(mongodb(?:\+srv)?:\/\/)[^\s"'`]*@/gi
const QUERY_PASSWORD = /(password=)[^&\s"'`]*/gi

/** `message` with `uri` (when given) replaced and every `scheme://user:pass@` masked. */
export function redactConnectionString(message: string, uri?: string): string {
  const exact = uri ? message.split(uri).join("<MONGODB_URI>") : message
  return exact
    .replace(MONGO_USERINFO, "$1***@")
    .replace(QUERY_PASSWORD, "$1***")
}
