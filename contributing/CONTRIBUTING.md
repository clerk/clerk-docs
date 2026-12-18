# Contributing to Clerk's documentation

Thanks for being willing to contribute to [Clerk's documentation](https://clerk.com/docs)! This document outlines how to effectively contribute to the documentation content located in this repository. See the [style guide](../styleguides/STYLEGUIDE.md) for more information on our guidelines for writing content. Write in [American English](../styleguides/STYLEGUIDE.md#use-american-english), such as `color` and `canceled`.

> [!IMPORTANT]
> Clerk's documentation is maintained in Clerk's internal monorepo, and the public [`clerk/clerk-docs`](https://github.com/clerk/clerk-docs) repository is its read-only mirror. External contributions still start in clerk-docs — nothing merges into the mirror directly. Write your change and open a pull request as described below. Once your PR is approved, a Clerk team member brings it into the monorepo with your commits and authorship preserved, and your change deploys to [clerk.com/docs](https://clerk.com/docs). Clerk employees directly contribute to the monorepo and can run migrations themselves with `pnpm migrate:clerk` (see the [migration skill](../.agents/skills/migrate-branch-to-clerk/SKILL.md)).

If you're contributing specifically to our hooks and components documentation, please refer to the [dedicated guide](./CONTRIBUTING-COMPONENTS-HOOKS.md).

<details open="open">
<summary><strong>Table of contents</strong></summary>

- [Contributing to Clerk's documentation](#contributing-to-clerks-documentation)
  - [Written in MDX](#written-in-mdx)
  - [Project setup](#project-setup)
  - [Related repositories](#related-repositories)
    - [Working with `clerk/javascript`](#working-with-clerkjavascript)
    - [Working with `clerk/dashboard`](#working-with-clerkdashboard)
    - [Working with `clerk/cli`](#working-with-clerkcli)
    - [Working with `clerk/skills`](#working-with-clerkskills)
    - [Working with `clerk_go`](#working-with-clerk_go)
  - [Creating an issue](#creating-an-issue)
  - [Creating a pull request](#creating-a-pull-request)
  - [Preview your changes](#preview-your-changes)
    - [Previewing changes locally (for Clerk employees)](#previewing-changes-locally-for-clerk-employees)
  - [Validating your changes](#validating-your-changes)
  - [Getting your contributions reviewed](#getting-your-contributions-reviewed)
  - [Deployment](#deployment)
  - [Repository structure](#repository-structure)
    - [Sidenav](#sidenav)
    - [Update the SDK selector](#update-the-sdk-selector)
      - [Add a new SDK](#add-a-new-sdk)
      - [Add an external SDK](#add-an-external-sdk)
      - [Update the 'key' of an SDK](#update-the-key-of-an-sdk)
  - [Editing content](#editing-content)
    - [File metadata](#file-metadata)
      - [Agent prompt](#agent-prompt)
      - [Metadata](#metadata)
      - [Search](#search)
      - [SDK](#sdk)
    - [Headings](#headings)
    - [Code blocks](#code-blocks)
      - [Highlighting](#highlighting)
      - [Collapsing sections of code](#collapsing-sections-of-code)
      - [TypeScript type for code block props](#typescript-type-for-code-block-props)
      - [Code block shortcodes](#code-block-shortcodes)
      - [Prettier integration](#prettier-integration)
    - [`<Steps />`](#steps-)
    - [Callouts](#callouts)
    - [`<CodeBlockTabs />`](#codeblocktabs-)
    - [`<Tabs />`](#tabs-)
    - [Tooltips](#tooltips)
    - [`<TutorialHero />`](#tutorialhero-)
    - [`<Cards>`](#cards)
    - [`<Properties>`](#properties-1)
    - [Tables](#tables)
    - [`<Include />`](#include-)
    - [`<Typedoc />`](#typedoc-)
    - [`<If />`](#if-)
    - [`<Accordion />`](#accordion-)
    - [Images and static assets](#images-and-static-assets)
    - [API reference docs](#api-reference-docs)
    - [Authoring SDK code examples](#authoring-sdk-code-examples)
    - [Documenting a new feature or reference](#documenting-a-new-feature-or-reference)
  - [Help wanted!](#help-wanted)

</details>

## Written in MDX

Clerk's documentation content is written in a variation of markdown called [MDX](https://mdxjs.com/). MDX allows us to embed React components in the content, unlocking rich, interactive documentation experiences. Clerk's documentation site also supports [GitHub Flavored Markdown](https://github.github.com/gfm/), adding support for things like tables and task lists.

Clerk's documentation uses [`mdx-annotations`](https://www.npmjs.com/package/mdx-annotations) which provides a consistent way to apply props to markdown elements. This is utilized for various features such as [controlling image quality](#images-and-static-assets) and [defining code block line highlights](#highlighting).

MDX files ([including any code blocks](#prettier-integration)) are formatted using [a custom Prettier plugin](https://github.com/clerk/clerk-docs/blob/main/prettier-mdx.mjs). It is recommended to enable "format on save" (or similar) in your code editor, but the formatter can also be run manually on all files using `pnpm run format`.

## Project setup

1.  Fork or clone the repo.
2.  Run `pnpm install` to install dependencies.
3.  Create a branch for your PR with `git checkout -b pr/your-branch-name`.

> Tip: If you forked the repo, keep your `main` branch pointing at the original repository
> and make pull requests from branches on your fork. To do this, run:
>
>     git remote add upstream https://github.com/clerk/clerk-docs.git
>     git fetch upstream
>     git branch --set-upstream-to=upstream/main main
>
> This will add the original repository as a "remote" called "upstream," Then
> fetch the git information from that remote, then set your local `main` branch
> to use the upstream main branch whenever you run `git pull`. Then you can make
> all of your pull request branches based on this `main` branch. Whenever you
> want to update your version of `main`, do a regular `git pull`.

## Related repositories

> [!NOTE]
> This section is aimed at Clerk team members. Some of the repositories below — `clerk/clerk` and `clerk/dashboard` — are private, and the companion-change steps only apply to internal contributors.

Documentation changes are often coupled to source code, generated content, or onboarding flows maintained in other repositories. Use these categories to identify when a documentation pull request needs a companion change:

- **Documentation application and content:** [`clerk/clerk`](https://github.com/clerk/clerk) _(private)_ contains the application that renders Clerk's documentation and the `clerk-docs/` directory where the documentation content lives. External contributions are made through the public [`clerk/clerk-docs`](https://github.com/clerk/clerk-docs) mirror.
- **JavaScript SDKs and TypeDoc generation:** [`clerk/javascript`](https://github.com/clerk/javascript) contains Clerk's JavaScript SDKs and is the source of the generated Typedoc API reference content used in the documentation; see [Working with `clerk/javascript`](#working-with-clerkjavascript) for more information.
- **Dashboard onboarding:** [`clerk/dashboard`](https://github.com/clerk/dashboard) _(private)_ contains the [Clerk Dashboard](https://dashboard.clerk.com) application, including the onboarding guides that accompany some documentation quickstarts. When changing one of those quickstarts, check whether its Dashboard onboarding guide needs the same update; see [Working with `clerk/dashboard`](#working-with-clerkdashboard).
- **Quickstarts and samples:** Each documentation quickstart includes an **Example repository** section that links to its canonical source repository. When changing a quickstart's code, configuration, or instructions, update the source repository as well and cross-link the companion pull request so reviewers can verify that the two remain aligned.
- **CLI and tooling:** [`clerk/cli`](https://github.com/clerk/cli) contains the source for Clerk CLI commands, options, and workflows. CLI documentation is maintained manually and must be verified against that source; see [Working with `clerk/cli`](#working-with-clerkcli).
- **Public agent skills:** [`clerk/skills`](https://github.com/clerk/skills) is the source of truth for Clerk's public agent skills. `clerk/clerk` publishes them through its `/.well-known` routes; see [Working with `clerk/skills`](#working-with-clerkskills).
- **API errors:** [`clerk/clerk_go`](https://github.com/clerk/clerk_go) _(private)_ contains Clerk's API source, including the error definitions that generate the API error reference pages; see [Working with `clerk_go`](#working-with-clerk_go).

### Working with `clerk/javascript`

The generated Typedoc API reference content comes from JSDoc comments in [`clerk/javascript`](https://github.com/clerk/javascript). To change that content, update the source comment in `clerk/javascript` rather than editing files under `clerk-typedoc/` by hand. Follow the [Typedoc JSDoc guide](https://app.notion.com/p/clerkdev/Typedoc-JSDoc-1df2b9ab44fe808a8cf2c9cca324ea89) and the [`clerk/javascript` authoring instructions](https://github.com/clerk/javascript/blob/main/docs/CONTRIBUTING.md#authoring-typedoc-information). See [`<Typedoc />`](#typedoc-) for how the generated content is included in a documentation page.

### Working with `clerk/dashboard`

Some documentation quickstarts are also represented in onboarding guides in [`clerk/dashboard`](https://github.com/clerk/dashboard). When changing one of these quickstarts, update the corresponding Clerk Dashboard onboarding guide and open a companion pull request in `clerk/dashboard`. Cross-link the documentation pull request and the `clerk/dashboard` pull request so reviewers can verify that the two flows remain aligned.

### Working with `clerk/cli`

Clerk CLI documentation is maintained manually and must be verified against the command source in [`clerk/cli`](https://github.com/clerk/cli). When documenting a command, option, or workflow, confirm its behavior against the implementation and help output. If the documentation change requires a corresponding CLI change, open a companion pull request in `clerk/cli` and cross-link the two pull requests.

### Working with `clerk/skills`

The public agent skills served from `/.well-known/skills` and `/.well-known/agent-skills` originate in [`clerk/skills`](https://github.com/clerk/skills). Skill names, descriptions, licenses, and files must be changed there first. The generator builds the registry in `src/app/(website)/.well-known/skills/skills.ts` and the Docs setup prompt in `clerk-docs/prompts/cli-setup.md` from the same `clerk/skills` revision, so don't edit either by hand. The setup prompt is the canonical `clerk-setup` skill without its frontmatter.

When a change merges in `clerk/skills`, it dispatches the Check skills registry workflow (`.github/workflows/check-skills-registry.yml`), which opens or updates an auto-merging refresh pull request. To refresh both files locally instead, run the following from the root of `clerk/clerk`:

```sh
pnpm skills:refresh
```

Pull requests that affect either generated file, the generator, or the workflow run `pnpm skills:check`. The check regenerates both files at the `clerk/skills` revision already recorded in `skills.ts` and fails if either committed file doesn't match, leaving a pull request comment with what differs and the exact `skills:refresh` command to run. The dispatched refresh handles new upstream changes separately. To catch up after a missed dispatch, run the workflow manually from the Actions tab.

### Working with `clerk_go`

The API error reference pages (`/docs/guides/development/errors/*`) are built from `data/api_errors.json`, which is extracted from the error definitions in [`clerk/clerk_go`](https://github.com/clerk/clerk_go) _(private)_ — Clerk's API source. The data file is generated and should not be edited by hand: the scheduled **Refresh API error docs** workflow in `clerk/clerk` (`.github/workflows/refresh-api-errors.yml`) regenerates it from the latest production deploy of `clerk_go` and opens a refresh pull request when it changes, which would silently revert any manual edit.

- To change an error's message or description, update its definition in `clerk_go` (`api/apierror/`) — the text comes from the Go code and its comments.
- Go doc `[Symbol]` references in descriptions render as inline code on the error pages.
- To pull in newly added errors immediately rather than waiting for the schedule, run the workflow manually (Actions → Refresh API error docs → Run workflow) instead of regenerating by hand.

The "Supported events" tables on the [Admin Logs](/docs/guides/dashboard/logs/admin-logs) and [Application Logs](/docs/guides/dashboard/logs/application-logs) pages work the same way. They're generated from the `event_stream` annotations in `clerk_go` (`api/shared/event_stream/payloads.proto`) and sit between `GENERATED:log-events` markers in each page. The scheduled **Refresh log event docs** workflow (`.github/workflows/refresh-log-docs.yml`) regenerates the marked region from the latest production deploy and opens a refresh pull request when it changes. A pull request that edits the region by hand fails its guard check. The prose outside the markers is hand-written.

- To change an event's description or group, update its `docs_description`, `docs_group`, or `docs_subgroup` in `clerk_go`.
- To list or hide an event, set its `docs_public` in `clerk_go`. Only events with `docs_public: true` appear.
- To change the payload fields an Application Logs event expands to, change its payload message in `payloads.proto`. The generator lists the same fields the Backend API accepts in `payload_filter` and `payload_fields`.
- To pull in new events immediately, run the workflow manually (Actions → Refresh log event docs → Run workflow).

## Creating an issue

If you have found a contribution you would like to make, but it is rather large, it is recommended to open an [issue](https://github.com/clerk/clerk-docs/issues) first. Doing so not only helps keep track of what you plan to work on, but also facilitates discussions with maintainers, who can provide valuable feedback and ideas even before you begin implementing changes.

Modifications such as correcting misspelled words, addressing grammatical or punctuation errors, or making similar minor adjustments probably don't require the creation of an issue. In such cases, you are welcome to proceed by creating a pull request.

The structure of the issue should be:

- **Title**: Summarize the problem you want to solve in one sentence, using an active voice. For example, "Fix broken "Home" link on sidenav"
- **Description ("Leave a comment")**: Discuss what your finding is, why it needs a solution, and where you found it/how it can be reproduced. Links, screenshots, and videos can be helpful tools!

## Creating a pull request

When you're ready to submit your contribution, you're going to create a [pull request](https://github.com/clerk/clerk-docs/pulls), also referred to as a PR.

If this is your first time, or you need a refresher on how to create a PR, you can check out this video:

[How to Contribute to an Open Source Project on GitHub](https://egghead.io/courses/how-to-contribute-to-an-open-source-project-on-github)

The structure of the PR should be:

- **Title**: Summarize the change you made, using an active voice. For example, "Fix broken "Home" link on sidenav"
  - If there is an issue that this PR is meant to resolve, the titles will probably be the same.
- **Description**: GitHub PRs are our source of truth, so descriptions should include as much relevant context as possible. Aim to be as detailed as possible (see [example](https://github.com/clerk/clerk-docs/pull/3003)).
  - If the PR is a result of a new feature or update, include links to the relevant source code PRs in their respective repos (e.g., `clerk/javascript`) and clearly explain the behavior before —> now. If they are `clerk/dashboard` changes, include screenshots/videos showing the before —> now updates. If this context already exists in the source code PR (`clerk/javascript`, `clerk/dashboard`, `clerk/clerk`, etc.), then just copy it over to the `clerk-docs` PR description, or vice-versa (if it’s in `clerk-docs` PR description, add it to the source code PR description). Writing up context shouldn’t be too hard - AI is very much your friend here!
  - The **Deadline** should always be filled out, even if the date is tentative/flexible. Try to provide a reasonable exact date so that it's trackable in the PR description. If there's truly no rush on it, write something like "No rush".

## Preview your changes

There are no preview deployments for pull requests on the mirror. Your reviewer previews your change as part of bringing it into the monorepo.

### Previewing changes locally (for Clerk employees)

Clerk employees can run the application and preview their documentation changes locally. To do this, follow the [instructions in the `clerk` README](https://github.com/clerk/clerk/tree/main?tab=readme-ov-file#getting-started).

## Validating your changes

Before committing, validate your changes locally with two complementary checks.

**Build the docs** with `pnpm run build:tsx`. The build validates content and reports two severities:

- **Failures** stop the build. These include invalid frontmatter (for example, an `sdk` value outside the set defined in [`scripts/lib/schemas.ts`](../scripts/lib/schemas.ts)), a missing `title`, [non-descriptive link text](../styleguides/STYLEGUIDE.md#use-descriptive-anchor-text) such as `here` or `Learn more`, [incorrect link-target annotations](../styleguides/STYLEGUIDE.md#use-consistent-link-targets), a lowercase [Clerk feature proper noun](../styleguides/STYLEGUIDE.md#capitalize-clerk-feature-proper-nouns) in prose, headings, frontmatter, or manifest nav titles (for example, "organization domains" instead of "Organization domains"), or frontmatter that fails to parse. (For a real example, [#3176](https://github.com/clerk/clerk-docs/pull/3176) shipped an invalid `sdk` key that broke the production build.)
- **Warnings** don't stop the build, but should still be resolved. These include a missing `description`, a doc that isn't in `manifest.json`, or a broken internal link or heading anchor.

Because warnings don't fail the build, a green build is not the same as a clean one — read the warnings before opening or merging a PR.

**Lint** with `pnpm run lint`. This checks formatting (Prettier), redirects, quickstarts, plain-text status tags (statuses render as pills or sidenav dots via the `tag` field and heading components, never as literal text like `(Beta)`), [relative links to Clerk-owned pages](../styleguides/STYLEGUIDE.md#use-consistent-link-targets), and more. Run `pnpm run lint:fix` to apply safe automatic fixes, including rewriting absolute `https://clerk.com/...` links in authored docs prose as relative links.

Neither check verifies **factual** claims about the external APIs and SDKs the docs describe (endpoints, versions, method signatures, how the reference renders). Verify those against their source repositories — see [`AGENTS.md`](../AGENTS.md) under "Verifying technical claims."

> [!IMPORTANT]
> Rebase long-lived PRs on the latest `main` (or merge it in) and re-build before merging. A change in another PR can invalidate frontmatter or links that were valid when your PR was opened.

## Getting your contributions reviewed

Once you open up a pull request with your changes, a member of the Clerk team will review your pull request and approve it, or leave addressable feedback. We do our best to review all contributions in a timely manner, but please be patient if someone does not take a look at it right away.

Once your pull request is approved, a member of the Clerk team brings it into Clerk's internal monorepo — your commits and authorship are preserved — and makes sure it gets deployed. Your pull request on the mirror is closed once your change ships.

## Deployment

The content rendered on https://clerk.com/docs deploys from Clerk's internal monorepo. The `main` branch of the [`clerk/clerk-docs`](https://github.com/clerk/clerk-docs) mirror is synced automatically on every change, so `main` there always matches what's live. Once your contribution is merged in the monorepo, it's reflected on https://clerk.com/docs shortly after.

## Repository structure

The documentation content is located in the [`/docs` directory](../docs/). Each MDX file located in this directory will be rendered under https://clerk.com/docs at its path relative to the root `/docs` directory, without the file extension.

For example, the file at `/docs/getting-started/quickstart/setup-clerk.mdx` can be found at https://clerk.com/docs/getting-started/quickstart/setup-clerk.

### Sidenav

The side navigation is powered by two things: the SDK selector and the manifest files — the main sidenav at [`/docs/manifest.json`](../docs/manifest.json), plus one flat, standalone sidenav per SDK that needs its own (currently [`/docs/manifest.ios.json`](../docs/manifest.ios.json) and [`/docs/manifest.android.json`](../docs/manifest.android.json)) that replaces the sidenav entirely while that SDK is active.

The SDK selector allows a user to choose the SDK of their choice, and depending on the option they select, the sidenav will update to show docs specific to that SDK. For example, if you were to choose "Next.js", you would see the sidenav update to show docs that are scoped to Next.js. Choosing "iOS" or "Android" swaps to that SDK's standalone `manifest.<sdk>.json` instead of filtering the main manifest.

- The logic for the SDK selector lives in `clerk/clerk`, which is a private repository that is only available to Clerk employees. Therefore, to update the SDK selector, such as adding new items, you must be a Clerk employee. For instructions on how to do so, see [this section](#update-the-sdk-selector). If you aren't a Clerk employee but have suggestions or concerns, please [submit an issue](https://github.com/clerk/clerk-docs/issues).

`manifest.json` is responsible for the structure of the sidenav, including setting the title and link for each sidenav item. Below is some helpful information on the typing and structure of the file.

[Manifest JSON schema →](../docs/manifest.schema.json)

<details>
<summary>Equivalent TypeScript types and descriptions</summary>

Every manifest file — `manifest.json` and each `manifest.<sdk>.json` — is `{ navigationType, navigation }`, where `navigation` is one **flat top-level array** — no array-of-arrays, no `flatNav` separators. Groups still nest their children the normal way, through a `SubNavItem`'s `items`:

```typescript
export type ManifestFile = {
  /**
   * 'sectioned': top-level groups with `topNav: true` become the sidenav's
   * top-level sections (tabs). This is `manifest.json`'s type.
   *
   * 'flat': one ungrouped sidenav, used as-is. This is every `manifest.<sdk>.json`'s
   * type — `topNav` has no effect there.
   */
  navigationType: 'sectioned' | 'flat'
  navigation: Nav
}

/**
 * A single top-level array. What used to be separate array-of-arrays "sections" is now
 * expressed with `topNav: true` (sectioned manifests) or `type: 'heading'` items
 * (in-page grouping, both manifest types) — never with nested arrays. A `SubNavItem`'s
 * `items` still nests groups as deep as the content needs.
 */
type Nav = Array<NavItem>

/**
 * A nav item is a link, a heading, or a collapsible group with nested `items`
 */
type NavItem = LinkItem | HeadingItem | SubNavItem

/**
 * A link to an internal or external page
 */
type LinkItem = {
  /**
   * The visible item text. May contain backticks (`) to render `<code>`
   *
   * @example 'Next.js Quickstart'
   * @example '`<SignIn>` and `<SignUp>`'
   */
  title: string
  /**
   * The item link. Internal links should be relative
   *
   * @example '/docs/getting-started/quickstart/overview'
   * @example 'https://example.com'
   */
  href: string
  /**
   * Lifecycle status dot to display next to the item text
   *
   * @example 'beta'
   * @example 'deprecated'
   * @example 'legacy'
   */
  tag?: string
  /**
   * Ownership pill to display next to the item text. Absence means
   * Clerk-maintained.
   *
   * @example 'community'
   */
  maintainer?: string
  /**
   * Icon to display next to the item text
   *
   * @example 'globe'
   * @see [Available icons]{@link https://github.com/clerk/clerk/blob/main/src/app/docs/icons.tsx}
   */
  icon?: string
  /**
   * Whether to enable text wrapping for the item text
   *
   * @default true
   */
  wrap?: boolean
  /**
   * Set to "_blank" to open link in a new tab
   */
  target?: '_blank'
}

/**
 * A plain grouping label rendered inline — not a nested array, has no `items`.
 * Replaces what the old array-of-arrays format expressed by starting a new inner array.
 */
type HeadingItem = {
  title: string
  type: 'heading'
}

type SubNavItem = {
  /**
   * The visible item text. May contain backticks (`) to render `<code>`
   *
   * @example 'Next.js Quickstart'
   * @example '`<SignIn>` and `<SignUp>`'
   */
  title: string
  /**
   * The nested sub-items
   */
  items: Nav
  /**
   * Lifecycle status dot to display next to the item text
   *
   * @example 'beta'
   * @example 'deprecated'
   * @example 'legacy'
   */
  tag?: string
  /**
   * Ownership pill to display next to the item text. Absence means
   * Clerk-maintained.
   *
   * @example 'community'
   */
  maintainer?: string
  /**
   * Icon to display next to the item text
   *
   * @example 'globe'
   * @see [Available icons]{@link https://github.com/clerk/clerk/blob/main/src/app/docs/icons.tsx}
   */
  icon?: string
  /**
   * Whether to enable text wrapping for the item text
   *
   * @default true
   */
  wrap?: boolean
  /**
   * Whether the nav item is one of the sidenav's top-level sections (tabs).
   * Meaningful in a `sectioned` manifest on a top-level item, or on a `topNav`
   * group's direct child — which becomes a child section. Two section levels
   * is the limit; deeper `topNav` nesting fails the build.
   *
   * @default false
   */
  topNav?: boolean
  /**
   * Whether to hide this group's own title, showing only its children
   */
  hideTitle?: boolean
}
```

Per-SDK manifests (`manifest.<sdk>.json`) use the exact same `NavItem` union, always as a single top-level flat array (`navigationType: 'flat'`). `clerk-docs/scripts/build-docs.ts` discovers them by checking, for every SDK in `scripts/lib/schemas.ts`'s `VALID_SDKS`, whether `docs/manifest.<sdk>.json` exists — for an SDK already in that enum, adding the file is enough, there's no separate registry to update. (A brand-new SDK key must first be added to `VALID_SDKS` — see "Add a new SDK".) Manifests carry no `sdk` property; the build rejects one. A page's SDK availability comes from its frontmatter `sdk:` and its `<page>.<sdk>.mdx` variants, a folder's from its children, and a `manifest.<sdk>.json`'s from its file name. A scoped internal page listed in `manifest.<sdk>.json` must support that file's SDK through either its base frontmatter or a matching variant; the build rejects a wrong-platform entry. Unscoped pages remain shared and external links are exempt. An external link, heading, or group with no pages cannot be scoped inside the shared manifest; if one must only appear for some SDK, it belongs in that SDK's `manifest.<sdk>.json`.

</details>

<details>
<summary>Visual representation of the manifest structure</summary>

```mermaid
flowchart TD
    A["manifest.json<br/>navigationType: sectioned"] --> B["Section (topNav: true)<br/>e.g. Guides"]
    A --> C["Section (topNav: true)<br/>e.g. Reference"]
    B --> D["HeadingItem<br/>type: heading"]
    B --> E["LinkItem<br/>title + href"]
    B --> F["SubNavItem (folder)<br/>title + items"]
    F --> G["LinkItem"]
    F --> H["SubNavItem (nested folder)"]

    C --> M["Nested section (topNav: true)<br/>e.g. SDK Reference, UI components"]
    C --> N["LinkItem / SubNavItem<br/>the section's own items"]
    M --> O["LinkItem"]
    M --> P["SubNavItem (folder)"]

    I["manifest.ios.json / manifest.android.json<br/>navigationType: flat"] --> J["HeadingItem"]
    I --> K["LinkItem"]
    I --> L["SubNavItem (folder)"]
```

A `topNav: true` group nested inside another one becomes a child section — that is how "SDK Reference" sits under "Reference". Two section levels is the limit: the sidenav can only ever have one section and one child section active, so a third level fails the build.

</details>

### Update the SDK selector

> For Clerk employees only. [_(Why?)_](#sidenav)

To update the SDK selector, the files you need are in `clerk/clerk`:

- https://github.com/clerk/clerk/blob/main/src/app/docs/SDKSelector.tsx
  - This is the logic behind how the SDK selector works and sets an SDK as active for the Docs. It's unlikely you'll touch this file, unless you are changing the logic behind how the SDK selector works.
- https://github.com/clerk/clerk/blob/main/src/app/docs/SDK.tsx
  - This is the source of truth for the SDK selector. The `sdks` object includes the list of available SDKs and renders in the order it's formatted as; we like to have the most popular SDKs at the top (Next.js, React, Expo, TanStack React Start, React Router, Express), and then the rest are alphabetized.

#### Add a new SDK

If the SDK has docs that are internal, i.e., maintained in `clerk-docs`, then follow these instructions. If the SDK has docs that are external, e.g., Python located at `https://github.com/clerk/clerk-sdk-python/blob/main/README.md`, then see the [section on adding an external SDK](#add-an-external-sdk).

To add a new SDK, you'll need the SDK name (e.g., `Next.js`), key (e.g., `nextjs`), and 2 SVG icons: one in color and one in grayscale. These must be converted to JSX syntax, not HTML / standard SVG syntax. You will need these SVG's because we list the Clerk SDK's on [https://clerk.com/docs](https://clerk.com/docs), [https://clerk.com/docs/reference/overview](https://clerk.com/docs/reference/overview), and if there is a quickstart for it, [https://clerk.com/docs/getting-started/quickstart/overview](https://clerk.com/docs/getting-started/quickstart/overview).

In this repo (`clerk/clerk`), under `clerk-docs/`:

1. `scripts/lib/schemas.ts`: add the SDK key to `VALID_SDKS`, and the icon name to the `icon` enum. These Zod enums are what the build enforces and what `manifest.<sdk>.json` discovery iterates.
1. `docs/manifest.schema.json`: mirror both, in `$defs.sdk` and `$defs.icon`. `scripts/delete-doc.mjs` reads the `sdk` enum.
1. `contributing/CONTRIBUTING.md`: add the SDK to the [`<If />` `sdk` values table](#if-) so authors know the key exists.
1. `scripts/lib/llms.ts`: add the display name to `SDK_DISPLAY_NAMES`; it names the SDK's section in `llms.txt`.
1. `scripts/search-regression-queries.ts`: add a golden query that boosts the SDK and expects its quickstart on top.
1. `scripts/check-redirects.ts`: add the SDK key to the hard-coded `knownSDKs` array so `:sdk` redirect patterns may name it.
1. Create `docs/getting-started/quickstart.<sdk>.mdx` with `sdk: <sdk>`. It rides the shared "Quickstart" manifest entry; set `navTitle` if the sidenav label should differ.
1. Add a card to `docs/getting-started/quickstart/overview.mdx`. `docs/index.mdx` and `docs/reference/overview.mdx` render `<SDKCards>` from `SDK.tsx` and need no edit.
1. End the quickstart with the appropriate next-steps partial: `frontend-sdks` for frontend SDKs or `backend-sdks` for backend SDKs. For a specialized SDK, add an `<If sdk="<sdk>">` block to `docs/_partials/quickstarts/next-steps/specialized-sdks.mdx` and include the `specialized-sdks` partial in the quickstart.
1. Create `docs/reference/<sdk>/overview.mdx` and any method pages, and add a `hideTitle: true` group for them under "SDK Reference" in `docs/manifest.json`. Manifest `tag`s are optional and, when present, must match the page's frontmatter; a `hideTitle` group renders only its children, so put status on the pages, not the group.
1. Opt the SDK into shared content by adding it to the `sdk:` lists of the pages that apply (hooks, components, objects, types, guides). Record what you excluded and why in the PR.
1. Opting a page in does not make its `<If sdk="react">` examples render; add an `<If sdk="<sdk>">` block with the SDK's import path, and check `dist/react/<page>` against `dist/<sdk>/<page>` for pages with examples on one side only.
1. Status is only ever `tag: beta` (or another lifecycle value) in frontmatter, on the manifest entry, and on the `SDK.tsx` entry. Never "(Beta)" in a title.

In this repo (`clerk/clerk`), under `src/`:

1. `src/app/docs/icons.tsx`: add the grayscale SVG to `icons` and the color SVG to `iconsLarge` under the same key, converted to JSX.
1. `src/app/docs/SDK.tsx`: add the entry with at least `title`, `icon`, `route`, `referenceRoute`, `category`, `description`, in alphabetical position after the popular SDKs. `src/app/docs/SDK.test.ts` enforces the order and the icon coverage.
1. `src/lib/mdx-to-markdown/convertMdxToMarkdown.ts`: add the display name to `sdkDisplayNames`.
1. `src/app/docs/search-request.test.ts`: add the key to the pinned list in the `searchSDKKeys` test. The search SDK filter derives from `SDK.tsx`, and the test pins it so a new key is a deliberate change.

Then verify: `cd clerk-docs && pnpm run build:tsx`, `pnpm test -- run` at the root, and a before/after `bun clerk-docs/scripts/check-nav-parity.ts --allow-default-change --allow-new-view <sdk> <before> <after>`: the shared tree changed, and the new SDK's view goes from empty to populated, which the checker reports as a diff unless you name it. The parity checker will list the new SDK's own view as a diff by design; the check passes as long as no other SDK's view shows a diff.

#### Add an external SDK

If the SDK has docs that are external, e.g., Python located at `https://github.com/clerk/clerk-sdk-python/blob/main/README.md`, then follow these instructions. If the SDK has docs that are internal, i.e., maintained in `clerk-docs`, then see the [section on adding a new SDK](#add-a-new-sdk).

To add a new SDK, you'll need the SDK name (e.g., `Python`), key (e.g., `python`), and 2 SVG icons: one in color and one in grayscale. These must be converted to JSX syntax, not HTML / standard SVG syntax. You will need these SVG's because we list the Clerk SDK's on [https://clerk.com/docs](https://clerk.com/docs) and [https://clerk.com/docs/reference/overview](https://clerk.com/docs/reference/overview).

In this repo (`clerk/clerk`), under `clerk-docs/`:

1. `scripts/lib/schemas.ts`: add the SDK key to `VALID_SDKS`, and the icon name to the `icon` enum. These Zod enums are what the build enforces and what `manifest.<sdk>.json` discovery iterates.
1. `docs/manifest.schema.json`: mirror both, in `$defs.sdk` and `$defs.icon`. `scripts/delete-doc.mjs` reads the `sdk` enum.
1. Nothing to add to `index.mdx` or `reference/overview.mdx`: both render their SDK cards from `src/app/docs/SDK.tsx` through `<SDKCards>`, so the entry you add there in the next section is what lists the SDK.

Now, the sidenav is set up to render the items for the new SDK you've added, and to link to the routes/doc files that you defined. However, you've got to get the SDK selector working as well:

In the `clerk/clerk` repo:

1. In the `src/app/docs/icons.tsx` file, add the SVGs. The grayscale version goes in the `icons` object while the color version goes in the `iconsLarge` object. Use the same key for both.
1. In the `src/app/docs/SDK.tsx` file, update the `sdks` object to include your new SDK. You should pass at least the following keys: `title`, `icon`, `external`, `category`.

#### Update the 'key' of an SDK

If you need to update the key of an SDK, because the logic is shared in `clerk-docs` and `clerk/clerk` repo's, both the old and the new keys must be kept as available. This is similar to deprecating an old key, and releasing a new key - you must still support the old key.

In the `clerk/clerk` repo:

1. In `clerk/src/app/docs/SDK.tsx`, change the necessary key in the `sdks` object.
1. In that same file, update the `sdkKeyMigrations` object by adding the old key as the key and the new key as the value. For example, if you were changing the `sdk` key to be `js` instead of `javascript`, you would do the following updates:

   ```diff
   const sdks = {
   -  'javascript': {
   +  'js': {
       ...
     }
   }


   const sdkKeyMigrations = {
   +  'javascript': 'js',
   }
   ```

Then, in this repo (`clerk-docs`):

1. In the `manifest.schema.json`, update the `sdk` enum to use the new key.
1. Update every frontmatter `sdk:` value, rename every `<page>.<old-key>.mdx` variant file, and rename `docs/manifest.<old-key>.json` if one exists.
1. In `scripts/lib/schemas.ts`, add the new key to `VALID_SDKS` alongside the old one (and mirror it in `manifest.schema.json`'s `$defs.sdk` enum), then remove the old key once nothing references it.
1. Find all uses of the `<If />` component that uses the old key and update them to use the new key.

## Editing content

As mentioned above, all of the documentation content is located in the **`/docs`** directory. If you are having trouble finding the file associated with a specific page on the live documentation site, try clicking the "Edit this page on GitHub" link.

### File metadata

Each file has frontmatter fields, which are defined like so:

```mdx
---
title: Page title
description: Some brief, but effective description of the page's content.
---
```

- **`title`** - The title of the page. Used to populate the HTML `<title>` tag and the h1 of the page. Supports markdown, e.g., ``title: '`<SignUp>`'``
- **`description`** - The description of the page. Used to populate a page's `<meta name="description">` tag
- **`tag`** - Optional. The page's lifecycle status, in lifecycle order: `experimental`, `beta`, `new`, `legacy`, `deprecated`, `removed`. Renders a status pill next to the page's h1 and adds a parenthesized suffix in the `.md` output. Prefer this over inline `(beta)` / `(deprecated)` in the title itself. The sidenav dot is separate: it comes from the `tag` field on the page's entry in `manifest.json`, so set both when a page's status should show in the sidenav too. The build fails when a manifest entry's `tag` or `maintainer` disagrees with the page's frontmatter — the manifest may omit a status the frontmatter states, but never contradict it. Folder-level tags are exempt (a folder's tag is an editorial statement about the collection, with no single doc to compare against).
- **`maintainer`** - Optional. Who maintains the thing this page documents: only `community` is valid, and absence means Clerk-maintained. Ownership is separate from lifecycle, so a page can be both community-maintained and in beta (`tag: beta` + `maintainer: community`) — both pills render.
- **`llmActions`** - Optional. Defaults to `true`. Set to `false` to hide the LLM actions ("Copy as markdown" / "Open in ChatGPT", etc.) that render under the page title. Pages with an `output="replace"` prompt hide them already (see the [`<Prompt />`](#prompt) section).

A page-level frontmatter `title` is **required** — the build fails without one. A `description` is strongly recommended on every page and the build **warns** when it's missing, but a missing `description` won't block the build.

#### Choosing a status

The status system is two axes, on purpose:

- **`tag`** answers "where is this in its life?" — `experimental` → `beta` → `new` → `legacy` → `deprecated` → `removed`.
- **`maintainer`** answers "who maintains this?" — `community`, or absent for Clerk-maintained.

They compose. A community SDK in beta is `tag: beta` + `maintainer: community` — not a new label.

Before proposing a new `tag` value, it must pass all three gates:

1. **It's a point on the lifecycle axis, not a modifier of one.** Compound names are the tell: "private beta", "limited GA", and "early access" are all an existing stage plus an access rule, which means they belong on a different axis. Don't fold a second dimension into the lifecycle enum.
2. **It's long-lived enough to justify reader education.** Every value is vocabulary readers and authors must learn. Private beta is typically the shortest-lived state a feature passes through — a permanent label for a transient state is a bad trade, and a stale one after GA is worse than none.
3. **It works as a glance, not a sentence.** A pill signals "how much should I trust this content?" If the reader's next question needs prose to answer ("how do I get access?"), the information belongs in a callout body, not a badge.

When something fails the gates, the escalation path is:

1. **Text first.** Use the closest lifecycle tag and say the rest in the callout body. A private beta is `tag: beta` plus a `> [!BETA]` body stating that it's invite-only and how to request access — the same pattern as pricing-gated features, which state the required add-on in prose:

   ```mdx
   ---
   title: Abuse and fraud protection
   tag: beta
   ---

   > [!BETA]
   > This feature is in a private beta with a small group of customers. To request
   > access, [contact support](/contact/support). It requires `@clerk/clerk-js`
   > 6.25.3 or later.
   ```

   Don't extract this into a shared partial or a canonical default body until at least three features need it — the access path is the part that varies per program, and it's the part readers came for.

2. **An `access` field second.** If gated programs become a recurring pattern (several simultaneous private betas, enterprise-gated features), model access as a third orthogonal field that composes with `tag` and `maintainer` — still not a new lifecycle value.

#### Metadata

The `metadata` frontmatter field can be used to define additional information about a documentation page, such as SEO metadata, social sharing tags, or indexing information. It allows you to control how the page appears in browsers, search engines, and social media previews. It has the following subfields:

| Name          | Type                      | Default | Description                                                                                                                                                  |
| ------------- | ------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `title`       | `string`                  | -       | Overrides the browser title and `<title>` meta tag.                                                                                                          |
| `description` | `string`                  | -       | Overrides the meta description shown in search results and link previews.                                                                                    |
| `authors`     | `Array<{ name: string }>` | `[]`    | Lists the authors of the page for structured data or article metadata.                                                                                       |
| `alternates`  | `object`                  | `{}`    | Defines canonical and alternate URLs for the page. See its properties below.                                                                                 |
| `openGraph`   | `object`                  | `{}`    | Configures [Open Graph](https://ogp.me/) data for social previews (Facebook, LinkedIn, etc). See its properties below.                                       |
| `twitter`     | `object`                  | `{}`    | Configures [X Cards](https://developer.x.com/en/docs/x-for-websites/cards/overview/abouts-cards) data for previews on X (Twitter). See its properties below. |
| `robots`      | `object`                  | `{}`    | Controls how crawlers index and follow the page. See its properties below.                                                                                   |

##### Examples

<details>
<summary>Set a custom browser title</summary>

```diff
  ---
  title: Example
+ metadata:
+   title: Example
  ---
```

</details>

<details>
<summary>Set SEO title and description</summary>

```diff
  ---
  title: Example
+ metadata:
+   title: Example
+   description: Example
  ---
```

</details>

<details>
<summary>Add page authors</summary>

```diff
  ---
  title: Example
+ metadata:
+   authors:
+     - name: Jane Doe
  ---
```

</details>

<details>
<summary>Define canonical or alternate URLs for your documentation page</summary>
<br />
<p><strong>This is set via the <code>alternates</code> field. It has the following subfields:</strong></p>

| Name        | Type     | Default | Description                                                              |
| ----------- | -------- | ------- | ------------------------------------------------------------------------ |
| `canonical` | `string` | -       | The canonical URL to avoid duplicate content across versions or domains. |

```diff
  ---
  title: Example
+ metadata:
+   alternates:
+     canonical: https://docs.example.com/
  ---
```

</details>

<details>
<summary>Configure Open Graph metadata for social media previews</summary>
<br />
<p><strong>This is set via the <code>openGraph</code> field. It has the following subfields:</strong></p>

| Name            | Type            | Default | Description                               |
| --------------- | --------------- | ------- | ----------------------------------------- |
| `title`         | `string`        | -       | Title displayed in social previews.       |
| `description`   | `string`        | -       | Description displayed in social previews. |
| `images`        | `Array<string>` | `[]`    | One or more image URLs for preview cards. |
| `publishedTime` | `string`        | -       | Publication timestamp.                    |
| `authors`       | `Array<string>` | `[]`    | Author names associated with the page.    |

```diff
  ---
  title: Example
+ metadata:
+   openGraph:
+     title: Clerk Organizations - invite users
+     description: Guide to sending and managing invitations within Clerk.
+     images:
+       - https://example.com/social-preview.png
  ---
```

</details>

<details>
<summary>Define X Cards metadata for the page</summary>
<br />
<p><strong>This is set via the <code>twitter</code> field. It has the following subfields:</strong></p>

| Name          | Type            | Default | Description                                  |
| ------------- | --------------- | ------- | -------------------------------------------- |
| `title`       | `string`        | -       | Title displayed in the Twitter card.         |
| `description` | `string`        | -       | Description displayed in the Twitter card.   |
| `images`      | `Array<string>` | `[]`    | Image URLs used in the Twitter card preview. |

```diff
  ---
  title: Example
+ metadata:
+   twitter:
+     title: Clerk Organizations - invite users
+     description: Guide to sending and managing invitations within Clerk.
+     images:
+       - https://example.com/social-preview.png
  ---
```

</details>

<details>
<summary>Control search engine indexing and crawler behavior.</summary>
<br />
<p><strong>This is set via the <code>robots</code> field. It has the following subfields:</strong></p>

| Name     | Type      | Default | Description                                          |
| -------- | --------- | ------- | ---------------------------------------------------- |
| `index`  | `boolean` | `true`  | Whether the page should appear in search results.    |
| `follow` | `boolean` | `true`  | Whether crawlers should follow links from this page. |

```diff
  ---
  title: Example
+ metadata:
+  robots:
+    index: false
+    follow: true
  ---
```

</details>

#### Search

The `search` frontmatter field controls how a page is indexed for docs search. Records are generated and pushed by `scripts/update-algolia-records.ts` — see the **Search index (Algolia)** section in `AGENTS.md` for how the index works. The field has the following subfields:

| Name       | Type            | Default | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ---------- | --------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `exclude`  | `boolean`       | `false` | Whether to exclude the page from search entirely                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `rank`     | `number`        | `0`     | The value to use for `weight.pageRank` in the index. See [Custom Ranking](https://www.algolia.com/doc/guides/managing-results/must-do/custom-ranking/) and [Boost search results with `pageRank`](https://docsearch.algolia.com/docs/record-extractor/#boost-search-results-with-pagerank)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `keywords` | `Array<string>` | `[]`    | Additional [searchable](https://www.algolia.com/doc/guides/managing-results/must-do/searchable-attributes/) keywords to include when indexing the page. These are not visible to users. Keywords rank with the same strength as the page **title**: a keyword match beats matches in headings and body content on other pages, so the page you add a keyword to will typically sweep the top results for that query. That makes a keyword the right tool when a page _should_ be the definitive answer for a term that isn't in its title — and a query hijack when it shouldn't. Every word of a multi-word keyword matches at title strength on its own — `native api` also boosts the page for plain "api" searches — and search treats hyphens as word breaks, so `reset-password` boosts "reset password". Only add a keyword when the page is the intended #1 result for that query _and_ no individual word in it hijacks a broader query; test the full keyword and each of its words, and run the search regression suite (see AGENTS.md) before merging. For example, [`docs/guides/secure/restricting-access.mdx`](https://clerk.com/docs/guides/secure/restricting-access) sets the `allowlist` keyword so it surfaces first when searching for "allowlist". To boost a page's ranking for terms it already contains, use `rank` instead. |

##### Examples

<details>
<summary>Exclude a page from search</summary>

```diff
  ---
  title: Example
+ search:
+   exclude: true
  ---
```

</details>

<details>
<summary>Boost a page in search results</summary>

```diff
  ---
  title: Example
+ search:
+   rank: 1
  ---
```

</details>

<details>
<summary>Show a page in results when searching for "supercalifragilisticexpialidocious"</summary>

```diff
  ---
  title: Example
+ search:
+   keywords:
+     - supercalifragilisticexpialidocious
  ---
```

</details>

#### Preview

The `preview` frontmatter field can be used to render a component preview at the start of the page. It has the following subfields:

| Name     | Type     | Default | Description                                                                                                                                               |
| -------- | -------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src`    | `string` | N/A     | The URL path to the live preview (e.g., `/sign-in`)                                                                                                       |
| `shadcn` | `object` | N/A     | Optional object containing framework-specific shadcn component names for installation references that renders a button to copy the shadcn install command |

The `shadcn` subfield supports the following framework keys:

| Name     | Type     | Description                                                            |
| -------- | -------- | ---------------------------------------------------------------------- |
| `nextjs` | `string` | The name of the Next.js Shadcn component (e.g., `nextjs-sign-in-page`) |

##### Examples

<details>
<summary>Add a preview with live demo</summary>

```diff
  ---
  title: Example
+ preview:
+   src: '/sign-in'
  ---
```

</details>

<details>
<summary>Add a preview with Shadcn component reference</summary>

```diff
  ---
  title: Example
+ preview:
+   src: '/sign-in'
+   shadcn:
+     nextjs: 'nextjs-sign-in-page'
  ---
```

</details>

#### SDK

The `sdk` frontmatter field defines what SDKs a page supports and makes the page visible in the sidenav only when one of those SDKs is selected by the [SDK selector](#sidenav).

For example, if `nextjs` and `react` were passed to the `sdk` frontmatter field, like so:

```diff
  ---
  title: `'<ClerkProvider>'`
  description: Lorem ipsum...
+ sdk: nextjs, react
  ---
```

This does a couple things:

- URL's are generated for this page per specified SDK. In this case, for the `/docs/clerk-provider.mdx` file, `/docs/nextjs/clerk-provider` and `/docs/react/clerk-provider` will be generated. One for `nextjs` and one for `react`.
  - The base url `/docs/clerk-provider` will still exist, but will show a grid of the available variants.
- The page will only show up in the sidenav if the user has one of the specified SDKs "active", which means selected in the [SDK selector](#sidenav).
- Links to this page will be "smart" and direct the user toward the correct variant of the page based on which SDK is active.
- On the right side of the page, a selector will be shown, allowing the user to switch between the different versions of the page.

The `sdk` list is not the whole story. A page's available SDKs are the base file's `sdk` list plus one SDK for every `<page>.<sdk>.mdx` variant beside it, so the base file only needs to list the SDKs it renders itself. See [Doc variants](#doc-variants).

#### navTitle

`navTitle` (optional, string) — sidenav label for the SDKs this file renders. Build-only (never written to generated MDX). Only takes effect on pages whose base file declares frontmatter `sdk`: on that base file, or on one of its `<page>.<sdk>.mdx` variant files. A `<page>.<sdk>.mdx` file beside a base file without `sdk:` fails the build (`variant-without-scoped-base`), with or without `navTitle`. The build emits one sidenav entry per distinct label. Example: `docs/getting-started/quickstart.mdx` sets `navTitle: Quickstart (App Router)` so the Next.js sidenav reads that while every other SDK reads the manifest's `Quickstart`.

### Doc variants

A **doc variant** is a version of a page that is specific to a particular SDK. For example, the `quickstart.react.mdx` page is a variant of the `quickstart.mdx` page that is specific to the React SDK. This is useful when you want to show different content for different SDKs but want to keep the route the same. A variant also adds its SDK to the page: `quickstart.mdx` declares `sdk: nextjs`, and its fifteen `quickstart.<sdk>.mdx` variants are what make the quickstart render for all sixteen SDKs. The base file's `sdk` list only needs the SDKs the base file itself renders.

> [!NOTE]
> When creating doc variants, there will be a base doc that is used as the reference for the variants. Take the example from before, `quickstart.mdx` would be the base doc. Base docs should always be written for Next.js as it's our most popular and maintained SDK.

**When would I use a doc variant?**

Say you have a doc where you want to support multiple SDKs, but it'd require changing a majority of the content for each SDK. Instead of using a bunch of `<Tabs />` or `<If />` components, which would bloat the doc and make it harder to maintain, you can create a doc variant.

### Headings

Headings should be nested by their rank. Headings with an equal or higher rank start a new section, headings with a lower rank start new subsections that are part of the higher ranked section. Please see the [Web Accessibility Initiative documentation](https://www.w3.org/WAI/tutorials/page-structure/headings/) for more information.

Headings should be written in **sentence-casing**, where only the first word of the heading is capitalized. For example, "This is a heading".

h1's are not necessary and are considered tech-debt, as the `title` property in the [frontmatter](#file-metadata) will set the h1.

`h2` and `h3` headings are automatically included in the table of contents. You can control this behavior by using the `toc` prop:

```mdx
{/* Replace the text for this heading in the table of contents */}

## Lorem ipsum {{ toc: 'Hello world' }}

{/* Exclude heading from table of contents */}

## Lorem ipsum {{ toc: false }}
```

Headings are automatically assigned an `id` attribute which is a slugified version of the text content. You can optionally override this by providing an `id` prop:

```mdx
{/* Replace the generated ID (`lorem-ipsum`) with `lipsum` */}

## Lorem ipsum {{ id: 'lipsum' }}
```

### Code blocks

Syntax-highlighted code blocks are rendered wherever markdown code blocks are used. To add syntax highlighting, specify a language next to the backticks before the fenced code block.

````
​```typescript
function add(a: number, b: number) {
  return a + b
}
​```
````

You can also specify a filename by passing the `filename` prop.

````
​```typescript {{ filename: 'add.ts' }}
function add(a: number, b: number) {
  return a + b
}
​```
````

If the code should run in a terminal, you can set the syntax highlighting to something like `sh` (shell) or `bash`. The file name should be set to `terminal`.

````
​```sh {{ filename: 'terminal' }}
npm i @clerk/nextjs
​```
````

#### Highlighting

You can highlight specific lines in a code block using the `mark` prop. For example, to highlight line `2` and lines `5-7`:

````mdx
```tsx {{ mark: [2, [5, 7]] }}
export function Page() {
  return null
}

export function Layout() {
  return null
}
```
````

![Code block with marked lines screenshot](../.github/media/code-block-mark.png)

You can also highlight specific strings using the `mark` prop. For example, to highlight `cssLayerName: 'clerk'`:

````mdx
```tsx {{ mark: ["cssLayerName: 'clerk'"] }}
<ClerkProvider
  appearance={{
    cssLayerName: 'clerk',
  }}
>
```
````

The `ins` (insert) and `del` (delete) props work in the same way as the `mark` prop but apply "diff" style highlighting with prepended `+` and `-` signs.

<details>
<summary><code>ins</code> and <code>del</code> example</summary>

````mdx
```tsx {{ ins: [2], del: [[5, 7]] }}
export function Page() {
  return null
}

export function Layout() {
  return null
}
```
````

![Code block with diff lines screenshot](../.github/media/code-block-diff.png)

</details>

You can also specify **deleted**, **inserted**, or **marked** lines by prepending them with a special character. This is available for any code block language except Markdown.

| Type     | Character |
| -------- | --------- |
| Deleted  | `-`       |
| Inserted | `+`       |
| Marked   | `=`       |

````mdx
```tsx
  export function App() {
-   return <Foo />
+   return <Bar />
  }
```
````

#### Collapsing sections of code

You can collapse sections of a code block by using the `fold` prop. The type for the `fold` prop is `Array<[start: number, end: number, label?: string]>`, where `start` and `end` define the inclusive range of lines to collapse, and `label` is a custom label for the expand button. By default the label will be `{n} lines collapsed`.

````mdx
```ts {{ fold: [[2, 4]] }}
export function Example() {
  useEffect(() => {
    // some long unimportant code here
  }, [])

  return null
}
```
````

<details>
<summary>Fold example</summary>

| Default                                                                                     | Expanded                                                                                     |
| ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| <img width="1204" height="416" alt="" src="../.github/media/code-block-fold-default.png" /> | <img width="1204" height="478" alt="" src="../.github/media/code-block-fold-expanded.png" /> |

</details>

You can also truncate a code block by using the `collapsible` prop. This will reduce the height of the code block by default and display an "expand" button to reveal the full code block.

````mdx
```ts {{ collapsible: true }}
// ...
```
````

<details>
<summary>Collapsible example</summary>

![Code block with collapsible lines screenshot](../.github/media/code-block-collapsible.png)

</details>

#### TypeScript type for code block props

```tsx
type LineNumber = number
type Mark = LineNumber | [start: LineNumber, end: LineNumber]

interface CodeBlockProps {
  filename?: string
  mark?: Array<Mark>
  ins?: Array<Mark>
  del?: Array<Mark>
  collapsible?: boolean
  fold?: Array<[start: LineNumber, end: LineNumber, label?: string]>
  /** Defaults to true. Set false to hide the line-number gutter. */
  lineNumbers?: boolean
  /** Soft-wraps long lines instead of scrolling horizontally. Renders as verbatim text: no gutter (`lineNumbers`/`prompt` don't apply) and no diff-marker inference. */
  wrap?: boolean
}
```

#### Code block shortcodes

You can use the following shortcodes within a code block to inject information from the user's current Clerk instance:

- `{{pub_key}}` – Publishable Key
- `{{secret}}` – Secret Key
- `{{fapi_url}}` – Frontend API URL

````mdx
```sh {{ filename: '.env' }}
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY={{pub_key}}
CLERK_SECRET_KEY={{secret}}
```
````

The video below shows what this example looks like once rendered. Notice the eye icon on the code block that once clicked on, reveals the user's Secret Key.

https://github.com/clerk/clerk-docs/assets/2615508/c1f3fc23-5581-481c-a89c-10c6a04b8536

#### Prettier integration

Code within code blocks is automatically formatted by Prettier when the containing MDX file is formatted. Formatting errors may occur due to invalid syntax and these will cause the "Lint" GitHub action to fail and prevent pull requests from being merged. This is a deliberate tool to help prevent syntax errors from finding their way into code examples.

Formatting can be disabled for a code block by setting the `prettier` prop to `false`, but this should only be used when absolutely necessary:

````mdx
```tsx {{ prettier: false }}
// ...
```
````

["prettier-ignore" comments](https://prettier.io/docs/en/ignore.html) are also supported to ignore _parts_ of a code block. This is preferred over the `prettier` prop where possible:

````mdx
```tsx
console.log('not ignored')

// prettier-ignore
console.log('ignored')
```
````

> [!NOTE]
> "prettier-ignore" comments are removed when a code block is rendered on the docs site.

### `<Steps />`

The `<Steps />` component is used to number a set of instructions with an outcome. It uses the highest heading available in the component to denote each step. Can be used with `h2` and `h3` headings.

```mdx
<Steps>

## Step 1

Do these actions to complete Step 1.

## Another step

### A heading inside a step

Do these actions to complete Step 2.

</Steps>
```

The image below shows what this example looks like once rendered.

![An example of a <Steps /> component](../.github/media/steps.png)

### `<Prompt />`

Agent prompts live in [`prompts/`](../prompts/) and are wired to pages entirely in MDX — there is no prompt frontmatter. The `<Prompt />` component renders them, with two orthogonal axes: `variant` picks the HTML rendering, `output` picks what agent-facing markdown does with the prompt:

```mdx
<Prompt variant="card" src="prompts/nextjs-quickstart.md" title="Add Clerk to Next.js" output="replace" />
```

All four props are required and validated at build time, and `src` is checked against the prompt library:

- **`variant`** - `card` (the install-prompt card, which renders the prompt's contents behind an expand control with a copy button) or `banner` (the compact inline banner with **Open in Cursor** and **Copy prompt** buttons — no expand control).
- **`src`** - The prompt file, which must use a `prompts/` path.
- **`title`** - The card or banner heading; also identifies the prompt in analytics.
- **`output`** - What agent-facing markdown does with the prompt:
  - `replace` - The page's `.md` route serves the prompt instead of the page (`?manual=1` bypasses it), and the LLM actions hide — this prompt is the page's agent artifact. One per page.
  - `inline` - The prompt's contents are embedded into the page's markdown output as a code block.
  - `link` - Markdown output links to the prompt file served by the `/docs/raw` route.

The card comes with a page-shape treatment, authored in the page's MDX with the copy included. The lead-in line above the card and the "Or set up Clerk yourself…" line are plain authored prose, and two more components carry the parts prose can't. Each is inert on pages without an active prompt (no `<Prompt />` declaration, or the prompt file failed to load), so the same source renders as a standard manual page there and in the `.md` route's `?manual=1` view:

- `<ManualSteps>` - Use in place of `<Steps>` for the manual step-by-step content — one per page, which the build enforces (the disclosure and the table of contents share a fixed id). While the prompt is active it collapses behind a **Step-by-step setup instructions** disclosure; the table of contents shows one entry for the collapsed disclosure and restores the individual step headings when it opens. Without an active prompt it renders as a plain `<Steps>` block. Both treatment primitives require an `output="replace"` prompt on the same page — the build fails otherwise, since `<PromptOnly>` content would never render and `<ManualSteps>` without a prompt is just `<Steps>`.
- `<PromptOnly>` - Wraps prose that refers to the prompt card, such as the "Hand this prompt to your agent…" lead-in and the "Or set up Clerk yourself…" line. Rendered while the prompt is active, hidden otherwise, and removed from all `.md` output — the manual markdown a prompt's fallback links point agents at must read cleanly without the card.

Two visibility rules that aren't prompt-specific also matter on these pages: `<If is="human">` renders in the browser but is removed from all agent-facing markdown (use it for content that helps people but distracts agents following steps), and bare content renders everywhere (use it for notes both audiences need, like the App-vs-Pages Router pointer). Pick the narrowest wrapper each piece of content actually justifies — or none.

Prompt files belong in the top-level [`prompts/`](../prompts/) directory so the rendered page and its agent-facing output share one source. When a page declares a primary prompt, its `.md` route returns the prompt instead of the manual page content; add `?manual=1` to bypass the prompt and return the converted manual page. The route also falls back to the converted manual content when the prompt file is missing or unreadable. If an install-prompt page's prompt is missing or blank, the HTML page renders without the card or its `PromptOnly` prose, and the manual steps render expanded.

### Callouts

A callout draws attention to something learners should slow down and read.

> [!NOTE]
> Callouts can be distracting when people are quickly skimming a page. So only use them if the information absolutely should not be missed!

Callout syntax is based on [GitHub's markdown "alerts"](https://docs.github.com/en/get-started/writing-on-github/getting-started-with-writing-and-formatting-on-github/basic-writing-and-formatting-syntax#alerts). To add a callout, use a special blockquote line specifying the callout type, followed by the callout information in a standard blockquote. The following types of callouts are available:

```mdx
> [!NOTE]
> Useful information that users should know, even when skimming content.

> [!TIP]
> Helpful advice for doing things better or more easily.

> [!IMPORTANT]
> Key information users need to know to achieve their goal.

> [!WARNING]
> Urgent info that needs immediate user attention to avoid problems, including risks or negative outcomes of certain actions. (`[!CAUTION]` was folded into `WARNING` — it still renders, but don't author new ones.)

> [!QUIZ]
> An opportunity for users to check their understanding.

> [!EXPERIMENTAL]
> Marks content as experimental — may change or be removed without notice. If the blockquote has no body, a canonical message is rendered automatically. Provide a body only when the default doesn't fit.

> [!BETA]
> Marks content as in beta. If the blockquote has no body, a canonical message about instability and a support link is rendered automatically. Provide a body only when the default message doesn't fit.

> [!LEGACY]
> Marks content as documenting a legacy API — still working, but slated for removal. If the blockquote has no body, a canonical message is rendered automatically. Provide a body to name the replacement (recommended).

> [!DEPRECATED]
> Marks content as deprecated. The body is REQUIRED and must name or link to the replacement API. The build fails if a `[!DEPRECATED]` callout has no body.

> [!REMOVED]
> Marks content as documenting a removed API. Like `[!DEPRECATED]`, the body is REQUIRED and must name the replacement or migration path; the build fails if a `[!REMOVED]` callout has no body.
```

The image below shows what this example looks like once rendered.

![An example of each callout type: NOTE, TIP, IMPORTANT, WARNING, QUIZ](../.github/media/callouts.png)

You can optionally specify an `id` attribute for a callout which allows for direct linking, e.g., `/docs/example#useful-info`:

```mdx
> [!NOTE useful-info]
> Useful information that users should know, even when skimming content.
```

You can create a collapsible section within a callout by using a thematic break (`---`). Content following the break is hidden by default and can be toggled by the user:

```mdx
> [!QUIZ]
> Why does handshake do a redirect? Why can’t it make a fetch request to FAPI and get a new token back that way? Not needing to redirect would be a better user experience.
>
> ---
>
> Occaecati esse ut iure in quam praesentium nesciunt nemo. Repellat aperiam eaque quia. Aperiam voluptatem consequuntur numquam tenetur. Quibusdam repellat modi qui dolor ducimus ut neque adipisci dolorem. Voluptates dolores nisi est fuga.
```

![An example of a collapsible section inside a quiz callout](../.github/media/callout-details.png)

#### Inline status tags in headings

For markdown headings that apply to a subset of the page (not the whole page), append an inline tag component instead of using frontmatter `tag`:

```mdx
#### Map custom attributes <BetaTag />
```

Available components: `<BetaTag />`, `<DeprecatedTag />`, `<ExperimentalTag />`, `<LegacyTag />`, `<NewTag />`, `<RemovedTag />`, and `<CommunityTag />` (ownership rather than lifecycle). Use page-level frontmatter `tag` / `maintainer` for whole-page status; these components are for section-level status within a page. When a heading's slug must survive adding a marker, pair the component with an explicit id override, e.g. `## \`createRouteMatcher()\` <RemovedTag /> {{ id: 'create-route-matcher' }}`.

### `<CodeBlockTabs />`

The `<CodeBlockTabs />` component renders multiple variations of a code block. It accepts an `options` property, which is an array of strings. For each option provided, it renders a code block.

````mdx
<CodeBlockTabs options={['npm', 'yarn', 'pnpm']}>

```sh {{ filename: 'terminal' }}
npm i @clerk/nextjs
```

```sh {{ filename: 'terminal' }}
yarn add @clerk/nextjs
```

```sh {{ filename: 'terminal' }}
pnpm add @clerk/nextjs
```

</CodeBlockTabs>
````

#### npm commands

npm codeblocks will automatically generate the commands for `pnpm`, `yarn`, and `bun` within a `<CodeBlockTabs />`.

````mdx
```npm
npm i @clerk/nextjs
```
````

Example output:

````mdx
<CodeBlockTabs options={["npm", "pnpm", "yarn", "bun"]}>
    ```bash {{ filename: 'terminal' }}
    npm i @clerk/nextjs
    ```

    ```bash {{ filename: 'terminal' }}
    pnpm add @clerk/nextjs
    ```

    ```bash {{ filename: 'terminal' }}
    yarn add @clerk/nextjs
    ```

    ```bash {{ filename: 'terminal' }}
    bunx add @clerk/nextjs
    ```

</CodeBlockTabs>
````

The image below shows what this example looks like once rendered.

![An example of a <CodeBlockTabs /> component with three tabs options for 'npm', 'yarn', and 'pnpm'. Each tab shows a code example of how to install the @clerk/nextjs package.](../.github/media/code-block-tabs.png)

### `<Tabs />`

The `<Tabs />` component structures content in a tabular format. It accepts an `items` property, which is an array of strings. For each option provided, it renders a `<Tab />` component, as shown in the example below.

```mdx
<Tabs items={['React', 'JavaScript']}>
  <Tab>

    Here is some example text about React.

  </Tab>

  <Tab>

    Here is some example text about JavaScript.

  </Tab>
</Tabs>
```

The video below shows what this example looks like once rendered.

https://github.com/clerk/clerk-docs/assets/2615508/9b07ba1d-8bb0-498b-935f-432d2d047ab6

### Tooltips

A tooltip is content that appears when the user hovers over a word or phrase in order to provide additional information. A common use case is for definitions.

Tooltips are defined in the `_tooltips` folder and written in MDX, but they do not support custom MDX components, like callouts or `<Tabs />` components. Try to keep the tooltip content as text.

The tooltip syntax is similar to a link, but with a `!` prefix, as shown in the following example:

```mdx
The ID of the [Active Organization](!active-organization) that the user belongs to.
```

Tooltips should follow the same styleguide as links - only add them on the first mention of a term and only in the highest heading section. So if a term is mentioned in an H2 section and again in its H3 section, it doesn't need to be added in the H3 section.

#### Tooltips across sections and components

Sibling heading sections have separate first-mention scopes. If a term first appears under two sibling H3 headings, add a tooltip to its first mention in each H3. A mention in their parent H2 covers both H3 sections.

Readers may view tabs, conditional `<If>` branches, and accordion panels independently. If a term is first introduced inside them, add a tooltip to its first mention in each tab, branch, or panel that uses it.

A `<Properties>` block and its `---`-separated property rows don't create new heading sections, so apply the first-mention rule across all property descriptions under the surrounding heading.

#### Acronyms and glossary

When the term is an acronym, put the tooltip ref on the acronym itself - `[OTP](!otp)` is the dominant pattern in the docs. If a first mention should also spell the term out, keep the ref on the acronym: `one-time password ([OTP](!otp))`.

Acronym tooltips also feed the docs search: the indexer derives an acronym ⇄ expansion synonym from the first bold text that pairs a recognized acronym (3–8 alphanumeric characters, starting with a capital letter) with its expansion (e.g., `**one-time password (OTP)**`). Two things follow:

- Match the bold expansion's singular/plural form to how docs page titles use the term. Synonyms are literal (no automatic plural matching), so a singular expansion won't match a page titled with the plural, and vice versa.
- Adding or editing a tooltip that contains such a pair is a search-relevance change and goes through the search regression gate - see `AGENTS.md` → "Search index (Algolia)".

Tooltips are also separate from [clerk.com/glossary](https://clerk.com/glossary), the marketing-site glossary (frontmatter-only entries in `src/app/(website)/glossary/_posts/` in the main clerk.com codebase). A new term can ship its tooltip and glossary entry in the same PR.

### `<TutorialHero />`

The `<TutorialHero />` component is used at the beginning of a tutorial-type content page. It accepts the following properties:

| Property                      | Type                                                                                                               | Description                                                                                                                                      |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `beforeYouStart`              | { title: string; link: string; icon: [string](https://github.com/clerk/clerk/blob/main/src/app/docs/icons.tsx) }[] | Links to things that learners should complete before the tutorial.                                                                               |
| `exampleRepo` (optional)      | { title: string; link: string }[]                                                                                  | Links to example repositories.                                                                                                                   |
| `exampleRepoTitle` (optional) | string                                                                                                             | The title for the example repository/repositories. Defaults to `'Example repository'` or `'Example repositories'`, but can be passed any string. |

```mdx
<TutorialHero
  beforeYouStart={[
    {
      title: 'Set up a Clerk application',
      link: '/docs/getting-started/quickstart/setup-clerk',
      icon: 'clerk',
    },
    {
      title: 'Create a Next.js application',
      link: 'https://nextjs.org/docs/getting-started/installation',
      icon: 'nextjs',
    },
  ]}
  exampleRepo={[
    {
      title: 'Clerk + Next.js App Router Quickstart',
      link: 'https://github.com/clerk/clerk-nextjs-app-quickstart',
    },
  ]}
/>
```

### `<Cards>`

The `<Cards>` component can be used to display a grid of cards in various styles.

Card links follow the [docs link rules](../styleguides/STYLEGUIDE.md#use-consistent-link-targets): external HTTP(S) URLs open in a new tab, while root-relative Clerk URLs stay in the current tab. Use root-relative URLs for Clerk pages in authored docs, except `https://clerk.com/discord`, which redirects externally. Add `{{ target: '_blank' }}` only for links to the API reference pages that the styleguide identifies.

`Cards` uses Markdown list syntax with each card separated by three dashes `---`.

To show a status pill on a card, add a `tag` annotation to the card's link — plain-text suffixes like `(beta)` in the link text are not supported:

```mdx
- [Prebuilt native components](/docs/reference/expo/native-components/overview){{ tag: 'beta' }}
```

```mdx
<Cards>

- [title](href)
- description

---

- [title](href)
- description
- ![alt text](/image.png)

---

- [title](href)
- description
- ![alt text](/docs/images/path/to/file.svg) (preferred) or {<svg viewBox="0 0 32 32">{/* icon */}</svg>} or <Icon name="clerk" />

</Cards>
```

#### Properties

| Property  | Type                                        | Description                                                              |
| --------- | ------------------------------------------- | ------------------------------------------------------------------------ |
| `variant` | `'default'  \| 'plain' \| 'cta' \| 'image'` | The visual style of the cards, default: `'default'` (see examples below) |
| `cols`    | `2 \| 3 \| 4`                               | The number of columns in the card grid, default: `2`                     |
| `level`   | `2 \| 3 \| 4`                               | The level to use for the card headings, default: `3`                     |

#### Examples

<details>
<summary><code>default</code> variant</summary>

![Cards default variant screenshot](../.github/media/cards-default.png)

```mdx
<Cards>

- [Quickstarts & Tutorials](/docs/getting-started/quickstart/overview)
- Explore our end-to-end tutorials and getting started guides for different application stacks using Clerk.

---

- [UI Components](/docs/reference/components/overview)
- Clerk's prebuilt UI components give you a beautiful, fully-functional user management experience in minutes.

</Cards>
```

</details>

<details>
<summary><code>default</code> variant with icons</summary>

![Cards default variant with icons screenshot](../.github/media/cards-default-icons.png)

```mdx
<Cards>

- [Quickstarts & Tutorials](/docs/getting-started/quickstart/overview)
- Explore our end-to-end tutorials and getting started guides for different application stacks using Clerk.
- ![alt text](/docs/images/path/to/file.svg) (preferred) or {<svg viewBox="0 0 32 32">{/* icon */}</svg>} or <Icon name="clerk" />

---

- [UI Components](/docs/reference/components/overview)
- Clerk's prebuilt UI components give you a beautiful, fully-functional user management experience in minutes.
- ![alt text](/docs/images/path/to/file.svg) (preferred) or {<svg viewBox="0 0 32 32">{/* icon */}</svg>} or <Icon name="clerk" />

</Cards>
```

</details>

<details>
<summary><code>plain</code> variant with icons</summary>

![Cards plain variant with icons screenshot](../.github/media/cards-plain-icons.png)

```mdx
<Cards variant="plain">

- [Quickstarts & Tutorials](/docs/getting-started/quickstart/overview)
- Explore our end-to-end tutorials and getting started guides for different application stacks using Clerk.
- ![alt text](/docs/images/path/to/file.svg) (preferred) or {<svg viewBox="0 0 32 32">{/* icon */}</svg>} or <Icon name="clerk" />

---

- [UI Components](/docs/reference/components/overview)
- Clerk's prebuilt UI components give you a beautiful, fully-functional user management experience in minutes.
- ![alt text](/docs/images/path/to/file.svg) (preferred) or {<svg viewBox="0 0 32 32">{/* icon */}</svg>} or <Icon name="clerk" />

</Cards>
```

</details>

<details>
<summary><code>image</code> variant</summary>

![Cards image variant screenshot](../.github/media/cards-image.png)

```mdx
<Cards variant="image">

- [What is Clerk authentication?](/docs/guides/configure/auth-strategies/sign-up-sign-in-options)
- Clerk offers multiple authentication strategies to identify legitimate users of your application, and to allow them to make authenticated requests to your backend.
- ![alt text](/what-is-clerk.png)

---

- [What is the "User" object?](/docs/guides/users/managing)
- The User object contains all account information that describes a user of your app in Clerk. Users can authenticate and manage their accounts, update their personal and contact info, or set up security features for their accounts.
- ![alt text](/user-object.png)

</Cards>
```

</details>

<details>
<summary><code>cta</code> variant</summary>

![Cards cta variant screenshot](../.github/media/cards-cta.png)

```mdx
<Cards variant="cta">

- [Join the Discord community](https://clerk.com/discord 'Join Discord')
- Join the official Discord community to connect with other developers.
- ![alt text](/docs/images/path/to/file.svg) (preferred) or {<svg viewBox="0 0 32 32">{/* icon */}</svg>} or <Icon name="clerk" />

---

- [Need help?](https://clerk.com/contact/support 'Get help')
- Contact the support team to get answers to your questions.
- ![alt text](/docs/images/path/to/file.svg) (preferred) or {<svg viewBox="0 0 32 32">{/* icon */}</svg>} or <Icon name="clerk" />

</Cards>
```

</details>

### `<Properties>`

The `<Properties>` component can be used to display a list of properties.

`Properties` uses Markdown list syntax with each property separated by three dashes `---`.

List properties alphabetically by property name. Mark optional properties with a trailing `?` in the property name.
This ordering also applies when `<Properties>` is used for function parameters, options, or return values.

```mdx
<Properties>

- `name`

description

---

- `name`
- `type`

description

description continued…

</Properties>
```

> [!NOTE]
> Typically `name` and `type` would make use of inline code (`` ` ``) but this not required

<details>
<summary>Example</summary>

![Properties screenshot](../.github/media/properties.png)

```mdx
<Properties>

- `path`
- `string`

The root path the sign-in flow is mounted at. Default: `/sign-in`

---

- `fallback`
- `React.ReactNode`

Fallback markup to render while Clerk is loading. Default: `null`

</Properties>
```

</details>

### Tables

Use standard markdown pipe tables. All tables are automatically styled with a bordered container, gray header row, sticky header on desktop, and a scroll fade indicator on mobile.

```mdx
| Name     | Type     | Description                  |
| -------- | -------- | ---------------------------- |
| `userId` | `string` | The user's unique identifier |
| `email`  | `string` | The user's primary email     |
```

#### Column alignment

Use [GFM alignment syntax](https://github.github.com/gfm/#tables-extension-) in the separator row to control horizontal text alignment:

- `:---` or `---` — left-aligned (default)
- `:---:` — centered
- `---:` — right-aligned

```mdx
| Feature        | Basic | Pro |
| -------------- | :---: | :-: |
| Email/Password |  Yes  | Yes |
| Social Login   |  No   | Yes |
```

#### Comparison markers

Use these components inside table cells to display styled comparison icons.

| Component                | Description                                                    |
| ------------------------ | -------------------------------------------------------------- |
| `<CompareYes />`         | Displays a green checkmark (✓)                                 |
| `<CompareNo />`          | Displays a red X (✗)                                           |
| `<ComparePartial>`       | Displays orange text. Defaults to "◐", accepts custom children |
| `<CompareNotApplicable>` | Displays gray text. Defaults to "—", accepts custom children   |

```mdx
| Feature        |                  Basic                   |      Pro       |
| -------------- | :--------------------------------------: | :------------: |
| Email/Password |              <CompareYes />              | <CompareYes /> |
| Social Login   |              <CompareNo />               | <CompareYes /> |
| MFA            | <ComparePartial>Limited</ComparePartial> | <CompareYes /> |
```

### `<Include />`

The `<Include />` component can be used to inject the contents of another MDX file. We like to use this component to include partial files that are used in multiple pages. This way, you write the content once and only have to maintain it in one place.

There are two types of partials you can use:

1. **Global partials** - Located in `/docs/_partials/` and can be referenced from any document.
2. **Relative partials** - Located in `_partials/` folders within any subdirectory and are scoped to documents near them.

#### Global partials

Global partials are stored in `/docs/_partials/` and can be included from any document using a path starting with `_partials/`:

```mdx
{/* Render `docs/_partials/code-example.mdx` */}

<Include src="_partials/code-example" />
```

Global partials are best for:

- Content that is reused across many different sections of the documentation.
- Shared components, code examples, or explanations that apply broadly.
- Content that doesn't belong to a specific topic area.

#### Relative partials

Relative partials are stored in `_partials/` folders within subdirectories and can be included using relative paths (`./` or `../`). The path is resolved relative to the document's directory.

**Same directory:**

If you have a document at `docs/billing/for-b2c.mdx` and a partial at `docs/billing/_partials/pricing-table.mdx`:

```mdx
<Include src="./_partials/pricing-table" />
```

**Parent directory:**

If you have a document at `docs/billing/plans/premium.mdx` and a partial at `docs/billing/_partials/shared-content.mdx`:

```mdx
<Include src="../_partials/shared-content" />
```

Relative partials are best for:

- Content that is specific to a particular section or topic area (e.g., billing-specific instructions).
- Content that is only used by a few documents in the same directory structure.
- Organizing partials near the documents that use them for better maintainability.

### `<Typedoc />`

The `<Typedoc />` component is used to inject the contents of an MDX file from the `./clerk-typedoc` folder. The files inside that folder are not manually created and maintained; they are automatically created from the [`clerk/javascript`](https://github.com/clerk/javascript) repository. This has a couple of implications:

- If you want to edit the contents of a file that contains a `<Typedoc />` component, you'll have to open a pull request in `clerk/javascript` and change the source file's JSDoc comment. For information on how to author Typedoc comments, see [this section](https://github.com/clerk/javascript/blob/main/docs/CONTRIBUTING.md#authoring-typedoc-information).
- Once your PR in `clerk/javascript` has been merged and a release is published, a GitHub action opens or updates the rolling Typedoc PR in Clerk's internal monorepo.

For example, in the `/reference/hooks/use-auth.mdx` file, if you want to render `./clerk-typedoc/react/use-auth.mdx`, you would embed the `<Typedoc />` component like this:

```mdx
<Typedoc src="react/use-auth" />
```

### `<If />`

The `<If />` component is used for conditional rendering. When the conditions are true, it displays its contents. When the conditions are false, it hides its contents. We commonly use this component to conditionally render content based on the **active SDK**. The **active SDK** is the SDK that is selected in the sidenav.

If you'd like to add support for a new SDK in a guide, but using the `<If />` component in the doc is getting too noisy, another option is to create a [doc variant](#doc-variant).

> [!IMPORTANT]
> This component cannot be used within code blocks.

| Props                          | Type                 | Comment                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------ | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `children`                     | `React.ReactNode`    | The content that will be conditionally rendered.                                                                                                                                                                                                                                                                                                                         |
| `condition?` (optional)        | `boolean`            | The condition that determines if the content is rendered.                                                                                                                                                                                                                                                                                                                |
| `sdk?` (optional)              | `string \| string[]` | Filter the content to only display based on the passed SDK(s). For example, if the `sdk` prop is set to `['nextjs', 'react']`, the content will only be rendered if the **active SDK** is Next.js or React.                                                                                                                                                              |
| `notSdk?` (optional)           | `string \| string[]` | Filter the content to only display based on the SDK(s) that were **NOT** passed. For example, if the `notSdk` prop is set to `['nextjs', 'react']`, the content will only be rendered if the **active SDK** is **NOT** Next.js or React.                                                                                                                                 |
| `ignoreSdkWarning?` (optional) | `boolean`            | Build-time directive that suppresses SDK scope validation for this `<If>` block. Use on direct (non-partial) pages when an `<If>` intentionally references SDKs outside the page's frontmatter/manifest scope — e.g., showing a callout to mobile SDK users on a generic page. **Do not use in partials** — partials are automatically handled by `fromPartial` marking. |

Available values for the `sdk` prop:

| SDK                    | Value                  |
| ---------------------- | ---------------------- |
| Next.js                | "nextjs"               |
| React                  | "react"                |
| JavaScript             | "js-frontend"          |
| Chrome Extension       | "chrome-extension"     |
| Electron               | "electron"             |
| Expo                   | "expo"                 |
| Android                | "android"              |
| iOS                    | "ios"                  |
| Express                | "expressjs"            |
| Fastify                | "fastify"              |
| React Router           | "react-router"         |
| Tanstack React Start   | "tanstack-react-start" |
| Go                     | "go"                   |
| Astro                  | "astro"                |
| Nuxt                   | "nuxt"                 |
| Vue                    | "vue"                  |
| Ruby / Rails / Sinatra | "ruby"                 |

To update the value, or `key`, for an SDK, see the [section on updating the key of an SDK](#update-the-key-of-an-sdk).

#### Examples

<details>
<summary>Filtered to a single SDK</summary>

```mdx
<If sdk="nextjs">This content will only be rendered if the active SDK is Next.js</If>
```

</details>

<details>
<summary>Filtered to either the Astro or React active SDK</summary>

```mdx
<If sdk={['astro', 'react']}>This content will only be rendered if the active SDK is Astro or React</If>
```

</details>

<details>
<summary>Filter within a filter</summary>

```mdx
<If sdk={['nextjs', 'react']}>
  This content will only be rendered if the active SDK is Next.js or React.
  <If sdk="nextjs">This content will only be rendered if the active SDK is Next.js</If>
</If>
```

</details>

<details>
<summary>Filter to all SDKs except the ones passed</summary>

```mdx
<If notSdk="nextjs">This content will only be rendered if the active SDK is **NOT** Next.js</If>
```

</details>

### `<Accordion />`

The `<Accordion />` component creates a vertically stacked set of interactive headings that each reveals a section of content. It has no props and accepts `<AccordionPanel />` children.

The `<AccordionPanel />` accepts a `title` and `children`.

| Prop       | Type              | Comment                                                   |
| ---------- | ----------------- | --------------------------------------------------------- |
| `children` | `React.ReactNode` | The content that will be rendered in the accordion panel. |
| `title`    | `string`          | The title of the accordion panel.                         |

```mdx
<Accordion>
  <AccordionPanel title="Can I use this?">It's available in v1.2.3 and above.</AccordionPanel>
  <AccordionPanel title="What if I still have questions?">Send and email to help@example.com.</AccordionPanel>
</Accordion>
```

The image below shows what this example looks like once rendered.

![An example of an <Accordion /> component](../.github/media/accordion.png)

### Images and static assets

Images and static assets should be placed in the `public/` folder. To reference an image or asset in content, prefix the path with `/docs`. For example, if an image exists at `public/images/logo.png`, to render it on a page you would use the following: `![Logo](/docs/images/logo.png)`.

When rendering images, make sure that you provide appropriate alternate text. Reference [this decision tree](https://www.w3.org/WAI/tutorials/images/decision-tree/) for help picking a suitable value.

Image captions can be added using [standard Markdown "title" syntax](https://www.markdownguide.org/basic-syntax/#images-1). For example, `![alt text](/docs/images/sign-in.png 'Clerk SignIn component.')`

#### Image props

<details>
<summary><code>dark</code></summary>
Use the `dark` prop to specify a different image to use in dark mode:

```mdx
![Logo](/docs/images/logo.png){{ dark: '/docs/images/logo-dark.png' }}
```

</details>

<details>
<summary><code>priority</code></summary>
https://nextjs.org/docs/app/api-reference/components/image#priority

```mdx
![Image](/docs/images/my-image.png){{ priority: true }}
```

</details>

<details>
<summary><code>quality</code></summary>
https://nextjs.org/docs/app/api-reference/components/image#quality

```mdx
![Image](/docs/images/my-image.png){{ quality: 90 }}
```

</details>

<details>
<summary><code>width</code> and <code>height</code></summary>
The `width` and `height` props can now be used to specify the (max) display size of an image in pixels.

```mdx
![alt text](/docs/images/my-image.png){{ width: 345 }}
```

| Without `width`                                                                          | With `width`                                                                          |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| <img width="1320" height="2736" alt="" src="../.github/media/image-width-without.png" /> | <img width="1320" height="1834" alt="" src="../.github/media/image-width-with.png" /> |

</details>

<details>
<summary><code>align</code></summary>

`align` can be set to `left`, `center`, or `right` to align an image horizontally. The default is `left`.

| `left`                                                                                | `center`                                                                                | `right`                                                                                |
| ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| <img width="1320" height="1834" alt="" src="../.github/media/image-align-left.png" /> | <img width="1320" height="1834" alt="" src="../.github/media/image-align-center.png" /> | <img width="1320" height="1834" alt="" src="../.github/media/image-align-right.png" /> |

</details>

<details>
<summary><code>variant</code></summary>

The `variant` prop can be used to display an image in a different style. Possible values are `default` and `browser`.

| `default`                                                                                  | `browser`                                                                                  |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| <img width="1706" height="1328" alt="" src="../.github/media/image-variant-default.png" /> | <img width="1706" height="1328" alt="" src="../.github/media/image-variant-browser.png" /> |

When using the `browser` variant the caption is displayed in the menu bar.

</details>

#### `<Gallery>`

The `Gallery` component displays multiple images in a grid layout. On mobile the images are laid out horizontally in a scrollable container.

<details>
<summary>Example</summary>

```
<Gallery>
  ![Light Mode](./ios-user-profile-view.png)
  ![Dark Mode](./ios-user-profile-view-dark.png)
</Gallery>
```

| Desktop                                                                              | Mobile                                                                             |
| ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| <img width="1266" height="1468" alt="" src="../.github/media/gallery-desktop.png" /> | <img width="720" height="1578" alt="" src="../.github/media/gallery-mobile.png" /> |

</details>

### API reference docs

The API reference documentation at `/docs/reference/*` is powered by [Scalar](https://scalar.com/) and displays OpenAPI specs for three APIs:

- [Frontend API](https://clerk.com/docs/reference/frontend-api)
- [Backend API](https://clerk.com/docs/reference/backend-api)
- [Platform API](https://clerk.com/docs/reference/platform-api)

> [!NOTE]
> Only Clerk team members can update API reference docs, as these docs are stored in private repositories. For instructions, see the [guide in Notion](https://www.notion.so/clerkdev/Contributing-to-Scalar-docs-2f92b9ab44fe80298124c794fdc7a9fb).

### Authoring SDK code examples

When a code example differs across SDKs, match the canonical partials [`create-user.mdx`](../docs/_partials/create-user.mdx) and [`delete-user.mdx`](../docs/_partials/delete-user.mdx). They show, per SDK, the correct import path, how to access auth, and how `clerkClient` is obtained and called — some SDKs import it directly, others call it, and some pass request context. These details vary by SDK and are easy to get wrong from memory.

The build does not execute code blocks, and Prettier only checks formatting, so neither will catch a wrong import or an incorrect `clerkClient` accessor. Copy the pattern from the canonical partials rather than reconstructing it.

### Documenting a new feature or reference

When you document a new feature or reference, some conventions are easy to miss because the build can't enforce them. Work through this checklist:

- **Is the feature in beta?** Set `tag: beta` in the page frontmatter, add a `> [!BETA]` callout to the page body (an empty one renders the canonical message), and add the same `"tag"` to the matching `manifest.json` entries so the sidenav dot matches the page. Don't hand-write `(beta)` in titles or create per-feature callout partials. Valid values are defined by the `tag` and `maintainer` enums in [`scripts/lib/schemas.ts`](../scripts/lib/schemas.ts).
- **Is the feature experimental?** Set `tag: experimental` and add a `> [!EXPERIMENTAL]` callout to the page body (an empty one renders the canonical message). Same shape as beta.
- **Is it community-maintained?** Set `maintainer: community` (frontmatter and/or manifest) — this is separate from lifecycle, so it composes with `tag: beta` etc.
- **Are you documenting a new SDK type or interface?** Give it its own page with a matching `manifest.json` entry, rather than documenting it inline within a method reference. Types from `@clerk/backend` go under `/docs/reference/backend/types/`. Frontend SDK types go under `/docs/reference/types/`. Some of these pages are hand-authored, like [`session-task.mdx`](../docs/reference/types/session-task.mdx). Others use [`<Typedoc />`](#typedoc-) to render content generated from `clerk/javascript`.

## Help wanted!

Looking to contribute? Please check out [the open issues](https://github.com/clerk/clerk-docs/issues) for opportunities to help out. Thanks for taking the time to help make Clerk's docs better!
