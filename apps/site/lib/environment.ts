/**
 * Which rows a deployment may see. Production, preview, and local data can share
 * one database, so every site table carries this value.
 */
export function siteEnvironment(override?: string): string {
  // The variable keeps its old name because deployments already set it.
  const value = (
    override ??
    process.env.SPARKADE_CREDIT_ENV ??
    process.env.VERCEL_ENV ??
    process.env.NODE_ENV ??
    'development'
  ).trim();
  return value || 'development';
}
