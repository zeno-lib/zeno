# @zeno-lib/authentication

## 0.3.0

### Minor Changes

- b28f89b: Email links land on the app that asked for them, so one Supabase project can serve several apps.
  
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

## 0.2.1

### Patch Changes

- 5348b07: The npm entries (`confirm/index` and `callback/index`) now ship built JavaScript with type
  declarations from `dist/`, instead of raw TypeScript from `src/` that an installed copy could not
  compile ("Unknown module type" in `next build`). Only those two entries are exported: the other
  `confirm/*` and `callback/*` modules were internal and are no longer reachable. The handlers and the registry auth flows also
  type-check in an app with Next's `typedRoutes` on.

## 0.2.0

### Minor Changes

- 833515c: OAuth provider sign-in, a code fallback on the verify page, and a magic link that reveals no account.
  
  **Breaking:** `SignIn` takes its ways to sign in as `methods`, in order, instead of the `magicLink` and `password` booleans and the `submitLabel` prop. An email method is `{ method: "magic-link" }` or `{ method: "password" }`, each with an optional `submitLabel`; an OAuth method is any Supabase provider, such as `{ method: "google", queryParams: { hd: "example.com", prompt: "select_account" } }`, with an optional `label`, `icon` and `scopes`. Without `methods`, it still offers a magic link, then a password. To migrate, `<SignIn magicLink={false} submitLabel="Go" />` becomes `<SignIn methods={[{ method: "password", submitLabel: "Go" }]} />`.
  
  **Breaking:** `Verify` is a server component, because it reads a cookie: render it from a server page, under `AuthProvider`, and move a `"use client"` page's other code into a client component it renders. Its `onError` now receives `(message, context)` and must be a Server Function (`"use server"`), as it crosses to the browser. Re-add the `verify` item to get its new `form.tsx`.
  
  **Breaking:** `useAuthForm()` throws outside `AuthProvider` instead of returning inert defaults, so render every form flow under it. `SignOut` takes no `supabase` prop: it creates its client from `@zeno-lib/supabase/next-client`, like `oauth-consent`, so `<SignOut />` works on any route. On a failed sign-out it now shows the error and stays, instead of going to `/sign-in` still signed in. `AuthProvider` and `AuthLayout` drop `resetPasswordRedirectPath` and `verifyRedirectPath`, which did nothing: remove them.
  
  - A link carrying `&fallback=code` shows the confirm button only in the browser that asked for it; anywhere else the page asks for the email and the code from the same email, which a mail scanner that clicks the button cannot type. Add `&fallback=code` and `{{ .Token }}` to the Magic Link and Reset Password templates to turn it on.
  - `@zeno-lib/authentication/callback/index` exchanges an OAuth provider's code for a session at `/auth/callback`, then follows `next` only on your app.
  - When no account has the email, a magic link now goes to `/email-sent` as if it were sent, instead of showing Auth's "Signups not allowed for otp", which told anyone which emails have an account. Auth's per-address email limit, which only an address with an account reaches, gets the same answer, in password recovery too. `AuthProvider`'s `onMagicLinkRefused` can keep the user on the form instead, with `SignIn`'s `refusedNotice` (or a short default) as the message.
  - Password sign-in goes to `next`, or `/` without one; it used to stay on `/sign-in`.
  - An OAuth sign-in returns to `AuthProvider`'s `appBaseUrl` when set, like the email flows. A form stays disabled until its redirect settles, then frees itself even when the redirect lands back on the same page.
  - `ErrorContainer` takes an `onError` to report unexpected errors, and shows the URL's message as a detail line, no longer as its title. `confirm` encodes the message it sends to `/error`.
  - `SignOut` signs out once, in an effect, not on every render. A second click on the verify button no longer sends the used token again. The consent screen releases its buttons when approving or denying fails on the network. `AuthLayout` renders its `footer`, and `SignIn` prerenders when the page reads `?email=`.

## 0.1.0

### Minor Changes

- 4f931ad: Registry items for Supabase Auth's OAuth 2.1 server: `oauth-consent` (the consent page: sign in and back, then allow or deny an app), `connected-apps` (the apps a user allowed, with Disconnect) and `oauth-clients` (admins register, rotate and delete OAuth clients through server actions behind an access check that refuses everyone until you fill it in).
  
  The sign-in flows return to the page's `next` query parameter when it is a path on your app, and `confirm` now follows `next` only when it is one too. It used to redirect to any URL, including another site's.

## 0.0.7

### Patch Changes

- f546f5c: The `confirm` handler type-checks against current `@supabase/supabase-js`, whose
  `EmailOtpType` is now an open string union. A `type` with no default route now
  redirects to `/` instead of passing `undefined` to `redirect()`.
- Updated dependencies [707eaf0]
  - @zeno-lib/supabase@0.1.1

## 0.0.6

### Patch Changes

- Updated dependencies [4c5d7a7]
  - @zeno-lib/supabase@0.1.0

## 0.0.5

### Patch Changes

- Updated dependencies [6cc8e9f]
  - @zeno-lib/supabase@0.0.5

## 0.0.4

### Patch Changes

- Updated dependencies [0b8794a]
  - @zeno-lib/supabase@0.0.4

## 0.0.3

### Patch Changes

- Updated dependencies [341f9f7]
  - @zeno-lib/supabase@0.0.3

## 0.0.2

### Patch Changes

- 4ed0309: Working release for @zeno-lib/supabase
- Updated dependencies [4ed0309]
  - @zeno-lib/supabase@0.0.2

## 0.0.1

### Patch Changes

- 439319c: First npm release
- Updated dependencies [439319c]
  - @zeno-lib/supabase@0.0.1
  - @zeno-lib/ui@0.0.1
