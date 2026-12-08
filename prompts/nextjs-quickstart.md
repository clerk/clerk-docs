# Add Clerk Authentication to Next.js

Set up Clerk authentication in this Next.js project. Check for the Clerk plugin first; it includes Clerk skills and the Clerk MCP server. Use the Clerk CLI to configure project files and keys.

## Existing authentication

Before `init`, inspect for existing auth — never env files. If the project already uses Clerk, skip `init`: a signed-out run could create another application and replace the project's keys. If Clerk works, report that setup is already complete. If the user reports missing keys, restore them for the existing application with the CLI after confirming which application the user wants. If integration files are missing, add only those pieces from the Next.js quickstart. Never create a replacement application. If a different auth provider exists, stop and get approval for migrating users, passwords/OAuth, routes, tokens, sessions, and rollout. Until then, do not run `init` or change providers, middleware, or auth routes.

## How the plugin and CLI work together

The plugin's MCP server helps with Clerk account work but cannot write project files or return secret keys. For Next.js, `npx -y clerk@latest init` needs no Clerk account. It detects agent environments and runs non-interactively, so no keys pass through the conversation. Signed out, it provisions a claimable application, writes dev keys to `.env.local`, and configures the SDK, provider, middleware, and auth routes. Signing in later claims it.

Before claiming, `npx -y clerk@latest enable orgs` and `npx -y clerk@latest config patch` work; Billing and some auth settings require claiming.

Without the full plugin, the CLI can install Clerk skills for the agent.

## Quick setup

Show this checklist and wait for approval:

```
Here's what I'll do to get you set up with Clerk.

1. Add Clerk's agent skills and MCP server for the coding agents on this machine, through the Clerk plugin where possible, if they aren't installed yet.
2. Set up Clerk in this project, or scaffold a new Next.js app with Clerk if this directory is empty.
3. Start your app with Clerk installed.
4. Stay signed out and optionally sign in later to claim the app, or sign in first to use an existing Clerk application.

Shall I proceed?
```

A yes approves every item, including the agent skills that `init` installs. Only if the user declines skills, add `--no-skills` to every `init` command. Otherwise never add it.

## Install the Clerk plugin

Check this agent's installed plugins, or ask the user to check. A copy of this prompt or Clerk MCP tools alone don't prove the plugin is installed. If the Clerk plugin is installed in this agent, skip installation. If the MCP server needs sign-in, guide authentication in the agent's MCP settings (Claude Code: `/mcp` → **Authenticate**) and continue with the CLI.

If the plugin is absent, the user's yes to the checklist approves installing it. Show Clerk's native plugin or connector card when this agent has a suggestion tool. Pass Clerk's ID directly; a name search can miss it:

- **ChatGPT and Codex:** `plugin_asdk_app_6ae4e34683b08191933207035aa0d3ac`
- **Claude:** connector `48a3eb31-a881-4d52-b179-1af31624356a` (MCP server only; no plugin or skills)

Wait for the user to finish the card and verify what it installed. If you have no card tool, or it rejects the ID, run the fallback after the user agrees to the checklist:

```bash
npx -y plugins add clerk/skills --yes
```

The command installs the Clerk plugin, with its skills and the [Clerk MCP server](https://mcp.clerk.com/mcp), into every detected coding agent. The agent may need a reload or restart to load the MCP server. Sign-in may follow in a browser or the agent's MCP settings. Continue with the CLI until the MCP tools are available.

For an agent the command doesn't support, the user can add the [Clerk MCP server](https://mcp.clerk.com/mcp) as a remote MCP server.

The Claude connector adds only the MCP server, so do not treat it as the full plugin. For a new Clerk project, `npx -y clerk@latest init` installs skills unless the user declines them. If the project already uses Clerk, `init` must be skipped; use the fallback above to install the full plugin after the user agrees to the checklist.

## Step 1: Run the Clerk CLI

No install needed — run Clerk CLI commands through the project's package runner: `npx -y clerk@latest <command>`, `pnpm dlx clerk@latest`, `bunx clerk@latest`, or `yarn dlx clerk@latest` (yarn 2+ only).

## Step 2: Sign in to Clerk (optional)

Stay signed out by default. Sign in before `init` only to use an existing Clerk application:

```bash
npx -y clerk@latest auth login
```

Pause while the user completes the login flow.

Then run `npx -y clerk@latest apps list --json`, show the names and IDs, and ask which application to use. Never choose for them.

## Step 3: Initialize Clerk

If the project already uses Clerk, skip `init` and preserve its application and keys. Follow the existing-auth instructions above for any missing keys or integration files.

If Step 2 selected an application, run:

```bash
npx -y clerk@latest init --app <application_id>
```

Otherwise, for an existing Next.js project, run:

```bash
npx -y clerk@latest init
```

`npx -y clerk@latest init` is the default setup action, signed in or not. It detects the framework and package manager and applies the Next.js setup described above. Do not pass `--framework` or `--pm` for existing projects unless the user explicitly wants to override detection or the CLI asks for those values.

If the directory is empty, ask the user which package manager they want to use. If they have no preference, use npm. Then scaffold a fresh Next.js app:

```bash
npx -y clerk@latest init --framework next --pm <package-manager>
```

If the directory has a leftover lockfile, match the package manager to it (`pnpm-lock.yaml` → `pnpm`, `yarn.lock` → `yarn`, `bun.lock`/`bun.lockb` → `bun`, `package-lock.json` → `npm`) instead of asking.

## Step 4: Fall back to manual setup when init is incomplete

Only do this if `npx -y clerk@latest init` has already run and failed — do not start here.

If `npx -y clerk@latest init` reports an error or does not finish the setup, finish manually: install `@clerk/nextjs`, create a middleware file that calls `clerkMiddleware()` from `@clerk/nextjs/server` (see Critical rules for the filename), and wrap the app with `<ClerkProvider>` as shown in Step 5.

## Step 5: Ensure clear auth controls are visible

Make sure the app has clear sign-in, sign-up, and signed-in user controls so the user can create and recognize their first account. Integrate them into the existing layout or navigation so they feel natural.

Use Clerk components from `@clerk/nextjs` such as `SignInButton`, `SignUpButton`, `Show`, and `UserButton`. Show sign-in and sign-up actions when signed out, and a user button when signed in. `<Show>` reads the request, so wrap it in `<Suspense>`. For example, in `app/layout.tsx`:

```tsx
import { ClerkProvider, SignInButton, SignUpButton, Show, UserButton } from '@clerk/nextjs'
import { Suspense } from 'react'
import './globals.css'

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <ClerkProvider>
          <header>
            <Suspense>
              <Show when="signed-out">
                <SignInButton />
                <SignUpButton />
              </Show>
              <Show when="signed-in">
                <UserButton />
              </Show>
            </Suspense>
          </header>
          {children}
        </ClerkProvider>
      </body>
    </html>
  )
}
```

If clear auth controls already exist, reuse or adapt them instead of duplicating them.

## Step 6: Verify the setup

After `npx -y clerk@latest init` completes, or when you skip it because the project already uses Clerk, run:

```bash
npx -y clerk@latest doctor
```

Then start the app, confirm the sign-in, sign-up, and signed-in user controls are visible, test the sign-in and sign-up flow, and fix any issues reported by the CLI.

Bot protection can block sign-ups in browsers you automate. If you test a new accountless app in one, run `npx -y clerk@latest users create --email <unique>+clerk_test@example.com --password <random-16-char-alphanumeric> --yes`, then sign in. If asked for a verification code, enter 424242. Tell the user you created this test user. For an existing app, ask the user before creating users. To test sign-up, use @clerk/testing: https://clerk.com/docs/guides/development/testing/playwright/overview.md

## Step 7: If using shadcn/ui

If `components.json` exists in the project root and Clerk components are used, install `@clerk/ui` with the project's package manager:

```bash
npm install @clerk/ui
```

Apply the theme in `app/layout.tsx`: import `shadcn` from `@clerk/ui/themes` and set `appearance={{ theme: shadcn }}` on `<ClerkProvider>`.

Add to global CSS:

```css
@import '@clerk/ui/themes/shadcn.css';
```

## Critical rules

- For projects that do not already use Clerk, setup is `npx -y clerk@latest init`, signed in or not. Do not install `@clerk/nextjs` or hand-write setup unless it has run and failed. For an existing Clerk project, preserve the application and add only missing integration files
- `npx -y clerk@latest init` writes `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY` to `.env.local`. Do not ask the user to copy keys
- Name the middleware file by the `next` version in `package.json`: `proxy.ts` on Next.js 16+, `middleware.ts` on 15 and below. The contents are identical; `npx -y clerk@latest init` creates it
- `auth()` from `@clerk/nextjs/server` is async. Always `await auth()`
- `ClerkProvider` goes inside `<body>`, not wrapping `<html>`
- When `next.config` sets `cacheComponents: true` (the `create-next-app` default), `next build` fails on request data read outside `<Suspense>`. Wrap `<Show>` in a Server Component and any Server Component that calls `auth()` or `currentUser()` in `<Suspense>`, as close to the auth-dependent UI as possible
- Never expose `CLERK_SECRET_KEY` in client code
- Use `@clerk/nextjs`, not `@clerk/clerk-react`
- Do not read or print existing environment variable files; ask the user for any missing non-sensitive configuration

Docs: https://clerk.com/docs/cli https://clerk.com/docs/llms.txt

## After setup

For a new app, have the user sign up as their first test user in the nav. After signup succeeds and a profile icon appears, congratulate them. If a "Configure your application" callout appears, tell them to click it. For a project already using Clerk, report what you verified and any missing pieces you added. Then recommend exploring: Organizations (https://clerk.com/docs/guides/organizations/overview), Components (https://clerk.com/docs/reference/components/overview), Dashboard (https://dashboard.clerk.com/).
