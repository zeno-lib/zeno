---
"@zeno-lib/authentication": minor
---

OAuth provider sign-in, a code fallback on the verify page, and a magic link that reveals no account.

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
