# Prepare this app for a Clerk signing key switch

This application uses Clerk for authentication. This Clerk instance is switching from a 2048-bit RSA signing key to a 3072-bit one, and its JWKS lists both keys during the switch. A backend that verifies Clerk tokens with a pinned public key (the `jwtKey` option, or an environment variable ending in `CLERK_JWT_KEY`) needs both keys configured, and a recent Clerk SDK that accepts several pinned keys and a key of that size. On an older SDK, a backend with both keys pinned can reject tokens signed with either key, with `token-invalid-signature`, and treat signed-in users as signed out. Verifying with the secret key, which fetches the JWKS, works on every version.

Your job is to check this codebase, tell me what you found, and fix what's missing once I approve. Don't change any code until you've shown me the report in step 5 and I've said yes. Don't read values from environment files or print secrets. Run the Clerk CLI as `npx -y clerk@latest` (or `pnpm dlx` / `bunx` / `yarn dlx` to match the project). Don't install it globally. Don't run `npx -y clerk@latest env pull`, because it overwrites the local keys.

## 1. Check the instance's key size

Run `npx -y clerk@latest api /jwks` for each instance this app uses. If the project isn't linked, run `npx -y clerk@latest auth login`, then `npx -y clerk@latest apps list --json`, then pass `--app <application_id> --instance dev` and `--instance prod`. For each key, report its `kid`, `alg`, and size from the number of characters in `n`: 512 characters means 3072-bit, and 342 characters means 2048-bit. The JWKS holds only public keys, so it's safe to print. If the CLI can't reach an instance, say so and assume 3072-bit.

## 2. Is a pinned key used?

Search code and config for `jwtKey` and for environment variables ending in `CLERK_JWT_KEY`. Include deployment config such as `vercel.json`, Docker files, CI files, and `.env.example`. Don't open any other `.env*` file. If the value could be set somewhere you can't read, such as a `.env` file or a hosting dashboard, ask me to confirm instead of assuming it isn't set.

Also look for other verifiers that pin a public key under another name: `BEGIN PUBLIC KEY` strings, JWT verification with libraries such as `jose` or `jsonwebtoken`, API gateway config, and services in other languages. Report each one you find, and report what you couldn't check as unverified.

For every backend that pins a key, check that it has both the current 2048-bit public key and the new 3072-bit public key configured (`jwtKey` or `CLERK_JWT_KEY`). Each Clerk instance has its own signing keys, so a production backend needs the production instance's new key. Report every backend that has only one of them. If the keys are in values you can't read, report the backend as unverified and ask me to confirm which keys it has. To fix one, configure both keys as https://clerk.com/docs/guides/sessions/signing-keys#set-both-keys describes.

## 3. Installed versions

List every `@clerk/*` package in each package and workspace of the repository, with its installed version. Use the package manager to get the `@clerk/backend` version the lockfile resolves to (`npm ls @clerk/backend --all`, `pnpm why @clerk/backend`, `yarn why @clerk/backend`, or `bun pm ls --all | grep @clerk/backend`). Report every resolved copy, not only the top-level one.

## 4. Compare with the minimums

The installed `@clerk/backend` decides it: 3.38.0 or later on Core 3, or 2.36.0 or later on Core 2. The framework SDKs below are the first releases that require it:

| Package                       | Core 3  | Core 2  |
| ----------------------------- | ------- | ------- |
| `@clerk/backend`              | 3.38.0  | 2.36.0  |
| `@clerk/nextjs`               | 7.13.0  | 6.39.12 |
| `@clerk/express`              | 2.1.107 | 1.7.88  |
| `@clerk/fastify`              | 3.1.117 | 2.6.40  |
| `@clerk/react-router`         | 3.7.19  | 2.4.22  |
| `@clerk/tanstack-react-start` | 1.7.30  | 0.29.20 |
| `@clerk/astro`                | 4.1.42  | 2.17.21 |
| `@clerk/nuxt`                 | 3.1.42  | 1.13.38 |
| `@clerk/hono`                 | 1.0.4   | none    |
| `@clerk/remix`                | none    | 4.13.55 |

- Stay on the project's current major (Core 2 or Core 3) unless I ask for a major upgrade.
- `@clerk/backend` 1.x (for example `@clerk/nextjs` 6.20 or earlier) has no release that accepts this key. Either upgrade to the versions above, or stop setting `jwtKey` and verify with the secret key.
- If a service in another language verifies Clerk tokens with a pinned public key, name it. Check that its JWT library accepts a 3072-bit RSA key and accepts more than one key. Don't assume either way.

## 5. Report, then fix

Give me a short report before changing anything:

1. Instance keys: size per instance, from step 1.
2. Pinned key: used, not used, or couldn't be determined, with the files. List every backend that has only one of the two keys configured.
3. Each `@clerk/*` package: its version, and met or not met.
4. The changes you propose, smallest first, and anything you couldn't verify.
5. The Clerk Dashboard asks me to confirm these before switching. For each, answer yes, no, or couldn't verify, with the evidence:
   - My backend uses `@clerk/backend` 3.38.0 or later (2.36.0 or later on Core 2), or a verifier that accepts more than one key
   - Both the current and the new public key are configured in my backend
   - My backend is redeployed with both keys. You can't see deployments, so check the deploy config and say what I need to confirm myself

If step 2 found no pinned key and no other verifier that pins a key, say that no change is needed, and stop there. If it couldn't be determined, still report the versions against the minimums.

After I approve, update the packages so the lockfile resolves `@clerk/backend` to a version that meets the minimum, and make the approved config changes so every pinned backend accepts both keys. Don't write key values into committed files; tell me which environment variables to set. Then run the project's own type check, lint, and tests. Remind me to deploy the update to every environment that uses this Clerk instance, and to run step 1 again against production after the deploy.
