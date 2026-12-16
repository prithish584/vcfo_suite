# 06 — Why this route needs no CORS and no token

A note so nobody "fixes" this later by loosening something.

## Every caller is on the Suite origin

The profile is read only by Suite's own pages (the card agents' panels), with an ordinary
`fetch` from `vcfosuite.com` itself.

Consequences:

- **Same-origin.** No CORS preflight, no `Access-Control-Allow-Origin`, no
  `Access-Control-Allow-Credentials`.
- **The Auth.js session cookie is sent normally.** It is `SameSite=Lax`, and this is
  not a cross-site request.
- **No second credential is needed.** No bearer token, no connection code, no
  engagement-scoped token route.

## What this means for the build

Build the route as an ordinary staff-scoped Suite route. Session cookie only. Do not
add:

- `Access-Control-*` headers of any kind
- An `OPTIONS` handler
- An env var listing other origins
- A token-issuing route
- Any change to the session cookie's `SameSite` attribute

If a future caller outside the Suite origin needs the profile, give it its own signed
route. Do not relax the cookie or add CORS here.
