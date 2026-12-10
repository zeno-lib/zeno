---
"@zeno-lib/authentication": minor
---

Email links land on the app that asked for them, so one Supabase project can serve several apps.

- **Breaking: the Magic Link and Reset Password templates build the link on `{{ .RedirectTo }}`, not `{{ .SiteURL }}`, and drop `next`.** The flows now always pass Auth the app's bare base URL (`AuthProvider`'s `appBaseUrl`, or the page's origin, with no trailing slash), and a magic link keeps the sign-in page's `next` in a cookie of the browser that asked, which `confirm` follows once the link signs the user in.
- **Breaking: `confirm` no longer reads `next` from any link** (Invite, Confirm signup and Change email templates included: a `&next=` there is ignored, and the type's default applies), and `/verify` no longer passes one on, nor gives `next` to `Verify`'s `onError` context. It follows the cookie for sign-in links only (`type=magiclink` or `type=email`), so a reset link always goes to `/reset-password`, still through `safeNextPath`, and only for the account the link was sent to, then deletes it once that link signs in. A link opened in another browser, through the code, goes to `/`.

Migration, in this order (deploy the code before you change the templates: an old flow puts `next` in `{{ .RedirectTo }}`, which the new template would turn into a broken link):

1. Upgrade `@zeno-lib/authentication` (the `confirm` route) and reinstall the registry flows together: an old `confirm` ignores the cookie, and old flows set none. Reinstall the flows that changed: `pnpm dlx shadcn@latest add zeno-lib/zeno/sign-in zeno-lib/zeno/verify` (and every flow that uses `components/context` or `components/sign-in-request`). If your own code calls `rememberSignInRequest()` from `components/auth/components/sign-in-request`, call `markSignInRequest()` instead (and `rememberSignInNext(email, next)` after sending a magic link).
2. Add each app's base URL to Auth's Redirect URLs exactly (`https://app.example.com`): `https://app.example.com/**`, which the MCP server docs used to suggest, doesn't match it. Only the Site URL's host passes unlisted; any other unlisted redirect becomes the request's `Referer` (a link ending in `//verify`) or the Site URL. Leave `appBaseUrl` unset, or make it the sign-in page's own origin (plus the Next `basePath`, if the app has one), since the sign-in cookies live on that host. Give the Site URL no trailing slash: a link sent without a redirect (from the dashboard) builds on it.
3. Change the two templates:

   ```html
   <a href="{{ .RedirectTo }}/verify?token_hash={{ .TokenHash }}&type=magiclink&fallback=code">
   <a href="{{ .RedirectTo }}/verify?token_hash={{ .TokenHash }}&type=recovery&fallback=code">
   ```
