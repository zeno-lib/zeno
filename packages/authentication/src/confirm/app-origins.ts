/**
 * The origins a server route counts as this app: the request's own, and,
 * behind a proxy where `request.url` names the internal host, the public
 * `NEXT_PUBLIC_SITE_URL`.
 */
export const appOrigins = (requestOrigin: string): string[] => {
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL
  return siteUrl ? [requestOrigin, siteUrl] : [requestOrigin]
}
