# `@zeno-lib/authentication`

Supabase auth flows, plus the consent and connected-apps screens of Supabase Auth's OAuth server.
The UI flows ship through the shadcn registry (`shadcn add zeno-lib/zeno/sign-in`, …) and drop into
`@/components/auth/*`; only the server-side handlers are on npm (`confirm` for email links,
`callback` for OAuth providers), so `exports` and `files` cover `src/confirm` and `src/callback`
alone, and `callback` may import only from those two folders. The user guide is in
[`user-management/authentication`](../../apps/docs/content/docs/core-framework/user-management/authentication.mdx).

## The email-prefetch guard

**This is the most important thing in the package.** Some mail scanners (such as Microsoft
Defender's Safe Links) fetch inbound URLs, which consumes the OTP before the user clicks.
`email-sent/` and `verify/` gate the redirect behind a manual button click to defeat this; the
rationale is in the docstring at the top of `src/verify/index.tsx`.

- **Never auto-redirect from `verify/`.** The commented-out `useEffect` there is a tombstone; leave
  it commented. Any change that auto-completes verification breaks magic links in the wild, and
  silently in dev.
- **Never verify a `token_hash` client-side.** It runs in `src/confirm/index.ts`; from a client
  component it leaks the token into browser history and breaks behind prefetch scanners. The
  `verify` and `verify-recovery` views do call `verifyOtp` in the browser, with the email and the
  code the user typed, which is the point of the code fallback.
- **The code fallback hinges on the marker cookie.** `verify/index.tsx` stays a server component so
  it can read `SIGN_IN_REQUEST_COOKIE`, and every flow that sends a sign-in or reset email calls
  `rememberSignInRequest()` on success. Without the mark the user's own click gets the code form.
  Its argument is the pending `next`: a path or `null` (clear it) once an email went out, and
  nothing when none did, so a rate-limited retry never strips the sent link's `next`.
- **An email link's redirect is the app's bare base URL, and `next` never rides in it.** The
  documented templates build `{{ .RedirectTo }}/verify?…`, so any path or query in
  `emailRedirectTo`/`redirectTo` breaks the link. `next` goes in `SIGN_IN_NEXT_COOKIE`
  (`src/confirm/sign-in-next.ts`, under `confirm/` because that ships on npm), which `confirm`
  follows for `magiclink` only, and deletes once that link is used (`email` is also Confirm signup's type). Never read
  `next` from the link's query: anyone can edit it.

## Rules

- **Registry sources ship verbatim.** Keep their imports in the consumer dialect (`@/components/ui/*`,
  `@/lib/utils`), keep intra-package imports relative so the generator bundles them, and import
  `toast` from `sonner` directly, because shadcn's sonner exports only `Toaster`.
- **Magic-link sign-in keeps `shouldCreateUser: false`.** Sign-up is a separate component; don't let
  sign-in create accounts.
- **A refused magic link reveals nothing by default.** `otp_disabled` (no account has the email)
  goes to `/email-sent` like a success, never to a toast with Auth's message. Only the app's
  `onMagicLinkRefused` returning `true` may keep the user on the form. So does
  `over_email_send_rate_limit` (in recovery too): only an address with an account reaches it.
- **Surface failures with `toast.error`**, and only re-throw after notifying. The host app must render
  `<Toaster />`.
- **The flows push to `/email-sent`, `/confirm?token_hash=…&type=…`, `/reset-password` and
  `/error`, and OAuth returns to `/auth/callback`.** There is no route map, so consuming apps mount
  exactly those paths.
- **Every `next` goes through `safeNextPath` (`src/confirm/safe-next-path.ts`)**: the sign-in flows,
  `confirm` and `callback` alike. An unchecked `next` makes a signed-in link an open redirect. It lives under
  `src/confirm/` because that folder ships on npm.
- **`oauth-clients/access.ts` refuses everyone by default.** Its actions use the secret key, and each
  is a public endpoint, so the shipped `canManageOAuthClients` stays `false` until the app fills it in.
- **An error message goes to `/error` through `errorPath`**, encoded, and the page never makes it
  its title: anyone can craft the URL.
- **The OAuth admin actions return their failures** (`{ ok: false, error }`): Next redacts a thrown
  server action error in production, and Auth's message is the one the admin needs.
- **A new `AuthView` needs an entry in `getAuthActions`** (`context.tsx`), or its form submits
  nothing. Sign-up submission is deliberately not wired there (see the comment at the bottom).

## Traps

- **`confirm/index.ts` and `callback/index.ts` call `redirect()`, which throws.** Never wrap it in a `try/catch` that
  swallows the signal.
- **`defaultNexts` routes `signup` to `/reset-password` on purpose**, because Supabase's signup
  confirm uses the same OTP machinery as recovery.
- **`getBaseUrl()` falls back to `http://localhost:3000`** without `globalThis.location.origin` or
  `NEXT_PUBLIC_SITE_URL`, so a server-side redirect can silently target localhost.
