// Things this script does

// Validates
// - The manifest structure and its contents
// - Markdown files and their required frontmatter fields:
//   - Ensures title is present (required)
//   - Warns if description is missing (optional)
//   - Validates SDK declarations in frontmatter
// - Validates internal doc links exist
// - Validates hash links point to headings
// - SDK filtering in three contexts:
//   1. Manifest: derives folder scope from children's frontmatter and manifest.<sdk>.json root scope; authored `sdk` is rejected by the schema
//      - Rejects internal pages that cannot render for a dedicated manifest's owning SDK
//   2. Frontmatter: Validates SDK declarations in document metadata
//   3. <If /> components: Ensures:
//      - Referenced SDKs exist in the manifest
//      - SDKs are available in the frontmatter
//      - SDK values match the list of valid SDKs
//      - Parent group SDK compatibility
// - Unique headings within documents
// - Typedoc content structure and references
// - Validates all embedded content (partials, typedocs) exists and is properly formatted

// Transforms
// - Content Integration:
//   - Embeds partial and tooltip content into markdown files
//   - Embeds typedoc content where referenced
//   - Handles special character encoding in typedoc tables
// - Link Processing:
//   - Updates links to SDK-specific docs to use <SDKLink /> components
//   - Removes .mdx extensions from doc links
// - SDK-Specific Processing:
//   - Generates SDK-specific versions of docs in their respective folders
//   - Creates "landing" pages for SDK-specific docs at original URLs
//   - Strips out content filtered by SDKs
// - Manifest Processing:
//   - Generates processed manifest.json with SDK scoping
//   - Applies inheritance rules for SDK scoping in the navigation tree

import fs from 'node:fs/promises'
import path from 'node:path'
import readdirp from 'readdirp'
import { remark } from 'remark'
import remarkFrontmatter from 'remark-frontmatter'
import remarkGfm from 'remark-gfm'
import remarkMdx from 'remark-mdx'
import symlinkDir from 'symlink-dir'
import { simpleGit } from 'simple-git'
import type { Node } from 'unist'
import { filter as mdastFilter } from 'unist-util-filter'
import { visit as mdastVisit } from 'unist-util-visit'
import reporter from 'vfile-reporter'
import yaml from 'yaml'
import { z } from 'zod'
import type { Root } from 'mdast'

import { generateApiErrorDocs } from './lib/api-errors'
import { generateTemplatesPage } from './lib/templates'
import { createConfig, type BuildConfig } from './lib/config'
import { watchAndRebuild } from './lib/dev'
import { errorMessages, safeError, safeFail, safeMessage, shouldIgnoreWarning } from './lib/error-messages'
import { getLastCommitDate } from './lib/getLastCommitDate'
import { readDocsFolder, writeDistFile, writeSDKFile } from './lib/io'
import {
  flattenTree,
  readManifest,
  readSDKManifest,
  traverseTree,
  traverseTreeItemsFirst,
  type Manifest,
  type NavigationType,
  type ScopedManifestGroup,
} from './lib/manifest'
import { parseInMarkdownFile } from './lib/markdown'
import { readPartialsFolder, readPartialsMarkdown } from './lib/partials'
import { isValidSdk, VALID_SDKS, type SDK } from './lib/schemas'
import {
  createBlankStore,
  DocsMap,
  getCoreDocCache,
  getMarkdownCache,
  getScopedDocCache,
  markDocumentDirty,
  Store,
} from './lib/store'
import { readTypedocsFolder, readTypedocsMarkdown, typedocTableSpecialCharacters } from './lib/typedoc'

import { documentHasIfComponents } from './lib/utils/documentHasIfComponents'
import { extractComponentPropValueFromNode } from './lib/utils/extractComponentPropValueFromNode'
import { extractSDKsFromIfProp } from './lib/utils/extractSDKsFromIfProp'
import { scopeHrefToSDK } from './lib/utils/scopeHrefToSDK'

import { VFile } from 'vfile'
import { writeLLMs as generateLLMs, listOutputDocsFiles } from './lib/llms'
import { checkPartials } from './lib/plugins/checkPartials'
import { checkTypedoc } from './lib/plugins/checkTypedoc'
import { filterOtherSDKsContentOut } from './lib/plugins/filterOtherSDKsContentOut'
import { insertFrontmatter } from './lib/plugins/insertFrontmatter'
import { embedLinks } from './lib/plugins/embedLinks'
import { validateLinks } from './lib/plugins/validateLinks'
import { validateAnchorText } from './lib/plugins/validateAnchorText'
import { validateManifestProperNouns, validateProperNouns } from './lib/plugins/validateProperNouns'
import { validateIfComponents } from './lib/plugins/validateIfComponents'
import { validateLinkTargets } from './lib/plugins/validateLinkTargets'
import { validateUniqueHeadings } from './lib/plugins/validateUniqueHeadings'
import { checkPromptInvariants, checkPrompts, readPrompts, writePrompts, type Prompt } from './lib/prompts'
import {
  createRedirectsBloomFilter,
  analyzeAndFixRedirects as optimizeRedirects,
  readRedirects,
  transformRedirectsToCompactObject,
  transformRedirectsToObject,
  writeRedirects,
  type Redirect,
  type RedirectOutput,
} from './lib/redirects'
import { checkTooltips } from './lib/plugins/checkTooltips'
import { readTooltipsFolder, readTooltipsMarkdown } from './lib/tooltips'
import { Flags, readSiteFlags, writeSiteFlags } from './lib/siteFlags'
import { removeMdxSuffix } from './lib/utils/removeMdxSuffix'
import { getRoutableDocHref } from './lib/utils/getRoutableDocHref'
import { createDocsLinkManifest, headingAnchorsForDistPage } from './lib/linkManifest'
import { existsSync } from 'node:fs'

const stringSchema = z.string()

// Matches backslashes so Windows-style path separators can be normalized to '/'.
const backslashRegex = /\\/g
// Matches a slug consisting solely of the literal word "index" (the root index page).
const rootIndexRegex = /^index$/
// Matches a trailing "/index" segment so it can be stripped from a slug.
const trailingIndexRegex = /\/index$/
// Matches a single trailing slash.
const trailingSlashRegex = /\/$/
// Matches the empty start of a string that does not already begin with '/', used to prefix one.
const missingLeadingSlashRegex = /^(?!\/)/

export const getSDKVariantInfo = (filePathInDocsFolder: string, href: string) => {
  const sdk = VALID_SDKS.find((candidate) => filePathInDocsFolder.endsWith(`.${candidate}.mdx`))
  if (sdk === undefined) return undefined

  const suffix = `.${sdk}`
  if (!href.endsWith(suffix)) return undefined

  return { sdk, baseHref: href.slice(0, -suffix.length) }
}

// Only invokes the main function if we run the script directly eg npm run build, bun run ./scripts/build-docs.ts
if (require.main === module) {
  main()
}

async function main() {
  const args = process.argv.slice(2)
  const sourceRevision =
    process.env.VERCEL_GIT_COMMIT_SHA?.trim() || (await simpleGit(__dirname).revparse(['HEAD'])).trim()

  const config = await createConfig({
    basePath: __dirname,
    sourceRevision,
    dataPath: '../data',
    docsPath: '../docs',
    baseDocsLink: '/docs/',
    manifestPath: '../docs/manifest.json',
    partialsFolderName: '_partials',
    distPath: '../dist',
    typedocPath: '../clerk-typedoc',
    localTypedocOverridePath: '../local-clerk-typedoc',
    publicPath: '../public',
    redirects: {
      static: {
        inputPath: '../redirects/static/docs.json',
        outputPath: '_redirects/static.json',
        outputCompactPath: '_redirects/static-compact.json',
        outputBloomFilterPath: '_redirects/static-bloom-filter.json',
      },
      dynamic: {
        inputPath: '../redirects/dynamic/docs.jsonc',
        outputPath: '_redirects/dynamic.jsonc',
      },
    },
    prompts: {
      inputPath: '../prompts',
      outputPath: '_prompts',
    },
    tooltips: {
      inputPath: '../docs/_tooltips',
      outputPath: '_tooltips',
    },
    siteFlags: {
      inputPath: '../flags.json',
      outputPath: '_flags.json',
    },
    ignoreLinks: ['/docs/quickstart'],
    ignorePaths: [
      '/docs/core-1',
      '/docs/core-2',
      '/docs/reference/backend-api',
      '/docs/reference/frontend-api',
      '/docs/reference/platform-api',
      '/pricing',
      '/support',
      '/discord',
      '/contact',
      '/contact/sales',
      '/contact/support',
      '/blog',
      '/changelog/2024-04-19',
    ],
    ignoreWarnings: {
      docs: {
        'index.mdx': ['doc-not-in-manifest'],
        'guides/overview.mdx': ['doc-not-in-manifest'],
        'getting-started/quickstart/overview.mdx': ['doc-not-in-manifest'],
        'reference/overview.mdx': ['doc-not-in-manifest'],
        'maintenance-mode.mdx': ['doc-not-in-manifest'],
        'guides/development/deployment/staging-alternatives.mdx': ['doc-not-in-manifest'],
        'reference/nextjs/errors/auth-was-called.mdx': ['doc-not-in-manifest'],
        'reference/nextjs/errors/signedin-is-not-available-in-clerk-nextjs.mdx': ['doc-not-in-manifest'],
        'reference/nextjs/errors/signedout-is-not-available-in-clerk-nextjs.mdx': ['doc-not-in-manifest'],
        'reference/nextjs/errors/protect-is-not-available-in-clerk-nextjs.mdx': ['doc-not-in-manifest'],
        'guides/development/upgrading/upgrade-guides/core-2/nextjs.mdx': ['doc-not-in-manifest'],
        'guides/development/upgrading/upgrade-guides/core-2/backend.mdx': ['doc-not-in-manifest'],
        'guides/development/upgrading/upgrade-guides/core-2/node.mdx': ['doc-not-in-manifest'],
        'guides/development/upgrading/upgrade-guides/core-2/expo.mdx': ['doc-not-in-manifest'],
        'guides/development/upgrading/upgrade-guides/core-2/fastify.mdx': ['doc-not-in-manifest'],
        'guides/development/upgrading/upgrade-guides/core-2/chrome-extension.mdx': ['doc-not-in-manifest'],
        'guides/development/upgrading/upgrade-guides/core-2/react.mdx': ['doc-not-in-manifest'],
        'guides/development/upgrading/upgrade-guides/core-2/remix.mdx': ['doc-not-in-manifest'],
        'guides/development/upgrading/upgrade-guides/core-2/javascript.mdx': ['doc-not-in-manifest'],
        'guides/development/ai-prompts.mdx': ['doc-not-in-manifest'],
        'guides/configure/auth-strategies/social-connections/all-providers.mdx': ['doc-not-in-manifest'],
        'guides/organizations/create-orgs-for-users.mdx': ['doc-not-in-manifest'],
        'getting-started/quickstart/setup-clerk.mdx': ['doc-not-in-manifest'],
        'pinning.mdx': ['doc-not-in-manifest'],

        // temp migration ignores
        'guides/development/webhooks/inngest.mdx': ['doc-not-in-manifest'],
        'guides/development/webhooks/loops.mdx': ['doc-not-in-manifest'],
      },
      typedoc: {
        // Enterprise connection test-run TypeDoc links target reference pages that do not exist yet.
        // These generated fragments are not embedded; remove the ignores when the pages are added.
        'backend/enterprise-connection-api/enterprise-connection-api.mdx': ['link-doc-not-found'],
        'backend/enterprise-connection-api/methods/get-enterprise-connection-test-run-list.mdx': ['link-doc-not-found'],
        'backend/enterprise-connection-test-run-log.mdx': ['link-doc-not-found'],
        'backend/enterprise-connection-test-run-oauth-payload.mdx': ['link-doc-not-found'],
        'backend/enterprise-connection-test-run-parsed-user-info.mdx': ['link-doc-not-found'],
        'backend/enterprise-connection-test-run-saml-payload.mdx': ['link-doc-not-found'],
        'backend/enterprise-connection-test-run.mdx': ['link-doc-not-found'],
        'react/use-o-auth-device-verification-return.mdx': ['link-doc-not-found'],
        'react/use-o-auth-device-verification.mdx': ['link-doc-not-found'],
        'shared/o-auth-application-namespace.mdx': ['link-doc-not-found'],
        'shared/use-o-auth-device-verification-return.mdx': ['link-doc-not-found'],
        'shared/use-o-auth-device-verification.mdx': ['link-doc-not-found'],

        // Device Trust JSDoc still links to the pre-Protect guides/secure/* path.
        // A redirect keeps the URL working; remove these once the upstream JSDoc is updated (PROT-1140).
        'shared/client-resource/properties.mdx': ['link-doc-not-found'],
        'shared/sign-in-future-resource/properties.mdx': ['link-doc-not-found'],
      },
      partials: {},
      tooltips: {},
    },
    validSdks: VALID_SDKS,
    manifestOptions: {
      wrapDefault: true,
      hideTitleDefault: false,
    },
    llms: {
      overviewPath: '_llms/llms.txt',
    },
    flags: {
      watch: args.includes('--watch'),
      controlled: args.includes('--controlled'),
      skipApiErrors: args.includes('--skip-api-errors'),
      skipGit: args.includes('--skip-git'),
      silenceTypedocErrors: args.includes('--silence-typedoc-errors'),
    },
  })

  const store = createBlankStore(config.flags.watch)

  const output = await build(config, store)

  if (config.flags.controlled) {
    console.info('---initial-build-complete---')
  }

  if (output !== '') {
    console.info(output)
  }

  if (config.flags.watch) {
    console.info(`Watching for changes...`)

    watchAndRebuild(store, config, build)
  } else if (output !== '') {
    process.exit(1)
  }
}

export async function build(config: BuildConfig, store: Store = createBlankStore(), abortSignal?: AbortSignal) {
  // Apply currying to create functions pre-configured with config
  const getManifest = readManifest(config)
  const getDocsFolder = readDocsFolder(config)
  const getPartialsFolder = readPartialsFolder(config)
  const getPartialsMarkdown = readPartialsMarkdown(config, store)
  const getTooltipsFolder = readTooltipsFolder(config)
  const getTooltipsMarkdown = readTooltipsMarkdown(config, store)
  const getTypedocsFolder = readTypedocsFolder(config)
  const getTypedocsMarkdown = readTypedocsMarkdown(config, store)
  const parseMarkdownFile = parseInMarkdownFile(config, store)
  const writeFile = writeDistFile(config, store)
  const writeSdkFile = writeSDKFile(config, store)
  const markdownCache = getMarkdownCache(store)
  const coreDocCache = getCoreDocCache(store)
  const scopedDocCache = getScopedDocCache(store)
  const getCommitDate = getLastCommitDate(config)
  const markDirty = markDocumentDirty(store)
  const scopeHref = scopeHrefToSDK(config)
  const getRoutableHref = getRoutableDocHref(config)

  abortSignal?.throwIfAborted()

  let staticRedirects: Record<string, RedirectOutput> | undefined = undefined
  let staticBloomFilter: unknown | undefined = undefined
  let staticCompactRedirects: Record<string, string> | undefined = undefined
  let dynamicRedirects: Redirect[] | undefined = undefined

  if (config.redirects) {
    const redirects = await readRedirects(config)

    const optimizedStaticRedirects = optimizeRedirects(redirects.staticRedirects)

    staticRedirects = transformRedirectsToObject(optimizedStaticRedirects)
    staticBloomFilter = createRedirectsBloomFilter(optimizedStaticRedirects)
    staticCompactRedirects = transformRedirectsToCompactObject(optimizedStaticRedirects)
    dynamicRedirects = redirects.dynamicRedirects

    console.info('✓ Read, optimized and transformed redirects')
  }

  abortSignal?.throwIfAborted()

  let prompts: Prompt[] = []

  if (config.prompts) {
    prompts = await readPrompts(config)
    console.info(`✓ Read ${prompts.length} prompts`)
  }

  abortSignal?.throwIfAborted()

  let siteFlags: Flags = {}

  if (config.siteFlags) {
    siteFlags = await readSiteFlags(config)
    console.info(`✓ Read ${Object.keys(siteFlags).length} site flags`)
  }

  abortSignal?.throwIfAborted()

  const apiErrorsFiles = await generateApiErrorDocs(config)
  if (!config.flags.skipApiErrors) {
    console.info('✓ Generated API Error MDX files')
  }

  const templatesFile = await generateTemplatesPage(config)
  if (templatesFile) console.info('✓ Generated templates MDX file')

  // The generated API error pages quote clerk_go's error copy verbatim, and
  // hand-edits to them are forbidden (the scheduled refresh would revert them),
  // so the proper-noun check skips these files — casing fixes go to clerk_go.
  const apiErrorFilePaths = new Set((apiErrorsFiles ?? []).map((file) => file.filePath))

  abortSignal?.throwIfAborted()

  const { navigationType: userManifestType, manifest: userManifest, vfile: manifestVfile } = await getManifest()
  console.info('✓ Read Manifest')

  abortSignal?.throwIfAborted()

  // Read the SDK specific manifests (eg manifest.ios.json, manifest.android.json). Each one
  // replaces the entire navigation while that SDK is active, so they are discovered here and
  // then run through the exact same processing pipeline as the main manifest below.
  const getSDKManifest = readSDKManifest(config)
  const sdkManifests: { sdk: SDK; navigationType: NavigationType; navigation: Manifest; vfile: VFile }[] = []

  for (const sdkName of config.validSdks) {
    const manifestFileName = `manifest.${sdkName}.json`
    const manifestPath = path.join(config.docsPath, manifestFileName)

    if (existsSync(manifestPath) === false) continue

    const sdkManifest = await getSDKManifest(manifestPath)

    sdkManifests.push({
      sdk: sdkName,
      navigationType: sdkManifest.navigationType,
      navigation: sdkManifest.navigation,
      vfile: new VFile({ path: path.join(config.docsRelativePath, manifestFileName) }),
    })
  }

  if (sdkManifests.length > 0) {
    console.info(`✓ Read ${sdkManifests.length} SDK manifest(s): ${sdkManifests.map(({ sdk }) => sdk).join(', ')}`)
  }

  // The main manifest never renders for an SDK that has its own manifest.<sdk>.json — that
  // SDK's keyed entry replaces it — so its root scope is every other SDK. Derived from the files
  // present, never authored, and undefined when no SDK manifest exists so single-manifest
  // setups stay unscoped. This is what keeps the pre-hydration render honest: before the site
  // swaps in the keyed tree, every default-tree item is CSS-hidden for those SDKs.
  const keyedSDKs = sdkManifests.map(({ sdk }) => sdk)
  const mainRootSDK: SDK[] | undefined =
    keyedSDKs.length > 0 ? config.validSdks.filter((sdk) => !keyedSDKs.includes(sdk)) : undefined

  // Every navigation entry, in a deterministic order: the default (main) manifest first, then
  // each SDK manifest in config.validSdks order. Ordering matters because the passes below
  // write in to the shared docsMap/routableDocsMap.
  const manifestEntries: {
    key: string
    owningSDK?: SDK
    navigationType: NavigationType
    navigation: Manifest
    vfile: VFile
    rootSDK: SDK[] | undefined
  }[] = [
    {
      key: 'default',
      navigationType: userManifestType,
      navigation: userManifest,
      vfile: manifestVfile,
      rootSDK: mainRootSDK,
    },
    ...sdkManifests.map(({ sdk, navigationType, navigation, vfile }) => ({
      key: sdk as string,
      owningSDK: sdk,
      navigationType,
      navigation,
      vfile,
      // A manifest.<sdk>.json only ever renders for that SDK, so its items inherit that scope
      // the same way the children of an sdk scoped group do.
      rootSDK: [sdk] as SDK[] | undefined,
    })),
  ]

  // Nav titles render in the sidenav but never pass through the remark
  // pipeline, so check them for lowercase Clerk feature proper nouns here.
  for (const entry of manifestEntries) {
    validateManifestProperNouns(config, entry.navigation, entry.vfile)
  }

  abortSignal?.throwIfAborted()

  const docsFiles = await getDocsFolder()
  console.info('✓ Read Docs Folder')

  abortSignal?.throwIfAborted()

  const cachedPartialsSize = store.partials.size
  const partials = await getPartialsMarkdown((await getPartialsFolder()).map((item) => item.path))
  console.info(`✓ Loaded in ${partials.length} partials (${cachedPartialsSize} cached)`)

  const cachedTooltipsSize = store.tooltips.size
  const tooltips = await getTooltipsMarkdown((await getTooltipsFolder()).map((item) => item.path))
  console.info(`✓ Loaded in ${tooltips.length} tooltips (${cachedTooltipsSize} cached)`)

  abortSignal?.throwIfAborted()

  const cachedTypedocsSize = store.typedocs.size
  const typedocs = await getTypedocsMarkdown((await getTypedocsFolder()).map((item) => item.path))
  console.info(
    config.flags.silenceTypedocErrors
      ? `✓ Read ${typedocs.length} Typedocs (${cachedTypedocsSize} cached, typedoc errors silenced)`
      : `✓ Read ${typedocs.length} Typedocs (${cachedTypedocsSize} cached)`,
  )

  abortSignal?.throwIfAborted()

  const docsMap: DocsMap = new Map()
  const docsInManifest = new Set<string>()

  // Grab all the docs links in the manifests
  for (const entry of manifestEntries) {
    await traverseTree({ items: entry.navigation }, async (item) => {
      if (!item.href?.startsWith(config.baseDocsLink)) return item
      if (item.target !== undefined) return item

      const ignore = config.ignoredPaths(item.href) || config.ignoredLinks(item.href)
      if (ignore === true) return item

      docsInManifest.add(item.href)

      return item
    })
  }
  console.info('✓ Parsed in Manifest')

  // Pages intentionally omitted from the manifest (their `doc-not-in-manifest` warning is ignored)
  // are recorded so the site can tell a deliberate omission from an unknown path. Derived after
  // `docsInManifest` is populated and gated on an actual manifest miss: a stale ignore entry for a
  // page that IS in the manifest must not land here, or a genuine future regression on that page
  // would be silently suppressed. The membership check mirrors the per-file `inManifest` logic below.
  const docsNotInManifest = [
    ...new Set(
      docsFiles.flatMap((file) => {
        if (!shouldIgnoreWarning(config, file.filePath, 'docs', 'doc-not-in-manifest')) return []

        const sdkVariant = getSDKVariantInfo(file.filePathInDocsFolder, file.href)
        const href = sdkVariant?.baseHref ?? file.href
        if (docsInManifest.has(href)) return []

        return [href.replace(trailingIndexRegex, '')]
      }),
    ),
  ].sort()

  abortSignal?.throwIfAborted()

  const cachedDocsSize = store.markdown.size
  // Read in all the docs
  const docsArray = (
    await Promise.all([
      ...docsFiles.map(async (file) => {
        const sdkVariant = getSDKVariantInfo(file.filePathInDocsFolder, file.href)

        // For SDK variant files, check if the base href is in manifest instead of the variant href
        const inManifest = docsInManifest.has(sdkVariant?.baseHref ?? file.href)

        const markdownFile = await markdownCache(file.filePath, () =>
          parseMarkdownFile(file, partials, tooltips, typedocs, prompts, inManifest, 'docs'),
        )

        if (sdkVariant) {
          // This is an SDK variant file - store it with the special key format for distinct SDK variants lookup
          // e.g., /docs/api-doc.react.mdx becomes /docs/api-doc.react
          const variantKey = `${sdkVariant.baseHref}.${sdkVariant.sdk}`
          docsMap.set(variantKey, markdownFile)
        }
        docsMap.set(file.href, markdownFile)

        return markdownFile
      }),
      ...(apiErrorsFiles
        ? apiErrorsFiles.map(async (file) => {
            const inManifest = docsInManifest.has(file.href)

            const markdownFile = await markdownCache(file.filePath, () =>
              parseMarkdownFile(file, partials, tooltips, typedocs, prompts, inManifest, 'docs'),
            )

            docsMap.set(file.href, markdownFile)

            return markdownFile
          })
        : []),
      ...(templatesFile
        ? [
            (async () => {
              const inManifest = docsInManifest.has(templatesFile.href)
              const markdownFile = await markdownCache(templatesFile.filePath, () =>
                parseMarkdownFile(templatesFile, partials, tooltips, typedocs, prompts, inManifest, 'docs'),
              )

              docsMap.set(templatesFile.href, markdownFile)

              return markdownFile
            })(),
          ]
        : []),
    ])
  ).map((doc) => {
    const variant = getSDKVariantInfo(doc.file.filePathInDocsFolder, doc.file.href)
    const isVariantFile = variant !== undefined
    const siblingVariants = config.validSdks.filter((sdk) => docsMap.has(`${doc.file.href}.${sdk}`))

    // A <page>.<sdk>.mdx is never written on its own; it only renders through its base doc. With
    // no base it would vanish from dist with nothing but a manifest warning, so fail instead.
    if (variant !== undefined && docsMap.get(variant.baseHref) === undefined) {
      safeFail(config, doc.vfile, doc.file.filePath, 'docs', 'variant-without-base', [
        doc.file.filePathInDocsFolder,
        variant.baseHref,
      ])
    }

    // Variants are only wired up for an SDK-scoped base doc, so a <page>.<sdk>.mdx beside an
    // unscoped base would be silently left out of dist. Fail instead of dropping content.
    if (!isVariantFile && siblingVariants.length > 0 && doc.frontmatter.sdk === undefined) {
      safeFail(config, doc.vfile, doc.file.filePath, 'docs', 'variant-without-scoped-base', [
        doc.file.href,
        siblingVariants,
      ])
    }

    const distinctSDKVariants = doc.frontmatter.sdk === undefined ? [] : siblingVariants

    if (doc.frontmatter.navTitle !== undefined && !isVariantFile && distinctSDKVariants.length === 0) {
      safeFail(config, doc.vfile, doc.file.filePath, 'docs', 'navtitle-without-variants', [doc.file.href])
    }

    if (doc.frontmatter.sdk === undefined) return doc

    const updatedMarkdownDocument = { ...doc, distinctSDKVariants }

    docsMap.set(doc.file.href, updatedMarkdownDocument)

    return updatedMarkdownDocument
  })
  console.info(`✓ Loaded in ${docsArray.length} docs (${cachedDocsSize} cached)`)

  // docsMap contains base hrefs AND variant keys (e.g. `/docs/quickstart.react`)
  // needed for internal build lookups. routableDocsMap contains only URLs that
  // are actually routable on the site, used for link validation.
  const routableDocsMap: DocsMap = new Map()
  docsArray.forEach((doc) => {
    routableDocsMap.set(doc.file.href, docsMap.get(doc.file.href) ?? doc)
  })

  abortSignal?.throwIfAborted()

  // Goes through and grabs the sdk scoping out of a manifest. Runs for every manifest entry
  // (the main manifest and each manifest.<sdk>.json), with `rootSDK` as the scope the whole
  // tree sits under — undefined for the main manifest, [sdk] for an SDK manifest.
  //
  // This pass only reads from docsMap; the scope it computes is written back to docsMap once,
  // after every entry has been walked (see combinedItemSDKs below).
  const applyManifestSDKScoping = (items: Manifest, rootSDK: SDK[] | undefined, vfile: VFile, owningSDK?: SDK) =>
    traverseTree(
      { items, sdk: rootSDK },
      async (item, tree) => {
        if (!item.href?.startsWith(config.baseDocsLink)) {
          return {
            ...item,
            // External links have no doc of their own, so they take the enclosing scope.
            sdk: tree.sdk,
          }
        }

        const ignore = config.ignoredPaths(item.href) || config.ignoredLinks(item.href)
        if (ignore === true) return item // even thou we are not processing them, we still need to keep them

        const doc = docsMap.get(item.href)

        if (doc === undefined) {
          safeMessage(config, vfile, item.href, 'docs', 'doc-not-found', [item.title, item.href])
          return item
        }

        // A dedicated manifest is a promise that every internal page it lists can render for
        // the SDK named by the file. Check the immutable content-derived availability here,
        // before manifest scoping can stamp that SDK on an otherwise unscoped doc. An unscoped
        // base doc is shared; otherwise distinct <page>.<sdk>.mdx variants extend its declared
        // frontmatter availability.
        if (owningSDK !== undefined && doc.frontmatter.sdk !== undefined) {
          const availableSDKs = [...doc.frontmatter.sdk, ...(doc.distinctSDKVariants ?? [])]

          if (!availableSDKs.includes(owningSDK)) {
            safeError(config, vfile, doc.file.filePath, 'docs', 'sdk-manifest-unsupported-page', [
              path.basename(String(vfile.path)),
              owningSDK,
              item.title,
              item.href,
              doc.frontmatter.sdk,
              doc.distinctSDKVariants ?? [],
            ])
          }
        }

        // Lifecycle status is stated in two places on purpose: frontmatter renders the page's h1
        // pill, the manifest renders the sidenav dot — set only when the status should show in the
        // sidebar too. The opt-in means the manifest may omit what the frontmatter states, but never
        // contradict it. Folder-level tags have no doc to compare against (a folder's tag is an
        // editorial statement about the collection) and are handled by the group callback below.
        //
        // The side to agree with is every doc this occurrence can render across its SDK scope:
        // each SDK in scope renders that SDK's distinct variant when one exists (e.g. user.ios.mdx
        // over user.mdx) and the base doc otherwise, so a shared-manifest pill has to agree with
        // the base and every in-scope variant, while manifest.<sdk>.json only answers to its own
        // SDK's rendering.
        if (item.tag !== undefined || item.maintainer !== undefined) {
          const occurrenceSDKs = tree.sdk ?? config.validSdks
          const renderedDocs = new Map([[doc.file.filePath, doc]])

          if (doc.distinctSDKVariants?.length) {
            renderedDocs.clear()

            for (const sdk of occurrenceSDKs) {
              const rendered =
                (doc.distinctSDKVariants.includes(sdk) ? docsMap.get(`${item.href}.${sdk}`) : undefined) ?? doc
              renderedDocs.set(rendered.file.filePath, rendered)
            }

            if (renderedDocs.size === 0) renderedDocs.set(doc.file.filePath, doc)
          }

          for (const [filePath, rendered] of renderedDocs) {
            if (item.tag !== undefined && item.tag !== rendered.frontmatter.tag) {
              safeError(config, vfile, filePath, 'docs', 'manifest-tag-frontmatter-mismatch', [
                item.title,
                filePath,
                item.tag,
                rendered.frontmatter.tag,
              ])
            }

            if (item.maintainer !== undefined && item.maintainer !== rendered.frontmatter.maintainer) {
              safeError(config, vfile, filePath, 'docs', 'manifest-maintainer-frontmatter-mismatch', [
                item.title,
                filePath,
                item.maintainer,
                rendered.frontmatter.maintainer,
              ])
            }
          }
        }

        // This is the sdk of the doc
        const docSDK = doc.sdk

        // This is the sdk of the parent group
        const parentSDK = tree.sdk

        // either use the defined sdk of the doc, or the parent group
        const sdk = docSDK ?? parentSDK

        return {
          ...item,
          sdk,
        }
      },
      async ({ items, ...details }, tree) => ({ ...details, sdk: tree.sdk, items }) as ScopedManifestGroup,
      (item, error) => {
        console.error('↳', item.title)
        throw error
      },
    )

  const sdkScopedManifestsFirstPass: {
    key: string
    navigationType: NavigationType
    rootSDK: SDK[] | undefined
    vfile: VFile
    tree: Awaited<ReturnType<typeof applyManifestSDKScoping>>
  }[] = []

  for (const entry of manifestEntries) {
    sdkScopedManifestsFirstPass.push({
      key: entry.key,
      navigationType: entry.navigationType,
      vfile: entry.vfile,
      rootSDK: entry.rootSDK,
      tree: await applyManifestSDKScoping(entry.navigation, entry.rootSDK, entry.vfile, entry.owningSDK),
    })
  }

  abortSignal?.throwIfAborted()

  // Combine the sdk scope that every occurrence of a doc resolved to, across every manifest,
  // before any of it is written back to the shared docsMap. Writing it out per manifest as we
  // walked would let whichever manifest mentions a doc first stamp it, hiding that doc from the
  // rest (eg the ios manifest stamping a doc the android manifest also lists).
  // A doc listed anywhere without a scope is universal; otherwise the scopes union.
  const combinedItemSDKs = new Map<string, { universal: boolean; sdks: SDK[] }>()

  for (const { tree } of sdkScopedManifestsFirstPass) {
    for (const item of flattenTree(tree)) {
      if (typeof item.href !== 'string') continue

      const scope = combinedItemSDKs.get(item.href) ?? { universal: false, sdks: [] }

      if (item.sdk === undefined) {
        scope.universal = true
      } else {
        for (const sdk of item.sdk) {
          if (scope.sdks.includes(sdk) === false) scope.sdks.push(sdk)
        }
      }

      combinedItemSDKs.set(item.href, scope)
    }
  }

  // If the doc does not already have an sdk assigned, but the manifests do, assign the combined
  // sdk from the manifests to the doc in the docsMap.
  for (const [href, scope] of combinedItemSDKs) {
    if (scope.universal === true || scope.sdks.length === 0) continue

    const doc = docsMap.get(href)

    if (doc && doc.sdk === undefined) {
      docsMap.set(href, { ...doc, sdk: scope.sdks })
    }
  }

  abortSignal?.throwIfAborted()

  // Derives the sdk of each folder from its children, and registers the sdk scoped variants of
  // each doc against routableDocsMap so links to them validate. docsMap is fully settled by the
  // time this runs, so every entry sees the same scoping regardless of the order they run in.
  const deriveManifestFolderSDKs = (
    items: Awaited<ReturnType<typeof applyManifestSDKScoping>>,
    rootSDK: SDK[] | undefined,
  ) =>
    traverseTreeItemsFirst(
      { items, sdk: rootSDK },
      async (item, tree) => {
        const doc = docsMap.get(item.href)

        if (doc?.frontmatter?.sdk) {
          const docSDKs = [...(doc.frontmatter?.sdk ?? []), ...(doc.distinctSDKVariants ?? [])]

          for (const sdk of docSDKs) {
            // For each SDK variant, add an entry to the routableDocsMap with the SDK-specific href,
            // ensuring that links like /docs/react/doc-1 point to the correct doc variant.

            const existingDoc = docsMap.get(doc.distinctSDKVariants?.includes(sdk) ? `${item.href}.${sdk}` : item.href)

            if (existingDoc === undefined) {
              throw new Error(`Existing doc not found for ${item.href}.${sdk}`)
            }

            routableDocsMap.set(getRoutableHref(item.href, docSDKs, sdk), {
              ...existingDoc,
              sdk: [sdk], // override this fake copy of the doc so links to it believe this is the correct sdk
            })
          }
        }

        return item
      },
      async ({ items, ...details }, tree) => {
        // This takes all the children items, grabs the sdks out of them, and combines that in to a list
        const groupsItemsCombinedSDKs = (() => {
          const sdks = items?.flatMap((item) => {
            // For manifest items with hrefs, include frontmatter SDK and distinctSDKVariants from the document
            if ('href' in item && item.href?.startsWith(config.baseDocsLink)) {
              const doc = docsMap.get(item.href)
              if (doc) {
                const sdks = [...(item.sdk ?? []), ...(doc.frontmatter?.sdk ?? []), ...(doc.distinctSDKVariants ?? [])]
                return sdks.length > 0 ? sdks : undefined
              }
            }
            return item.sdk
          })

          // If the child sdks is undefined then its core so it supports all sdks
          const uniqueSDKs = Array.from(new Set(sdks.flatMap((sdk) => (sdk !== undefined ? sdk : config.validSdks))))

          return uniqueSDKs
        })()

        // This is the sdk of the group
        const groupSDK = details.sdk

        // This is the sdk of the parent group
        const parentSDK = tree.sdk

        // If there are no children items, then we either use the group we are looking at sdks if its defined, or its parent group
        if (groupsItemsCombinedSDKs.length === 0) {
          return { ...details, sdk: groupSDK ?? parentSDK, items } as ScopedManifestGroup
        }

        // A folder under a root scope (the main manifest's derived scope, or a manifest.<sdk>.json's
        // own SDK) never renders outside that scope, so the inherited list is the ceiling. Within
        // it, the folder is only as wide as its children: an inherited scope must not claim SDKs
        // that no child renders for.
        if (groupSDK !== undefined) {
          return {
            ...details,
            sdk: groupSDK.filter((sdk) => groupsItemsCombinedSDKs.includes(sdk)),
            items,
          } as ScopedManifestGroup
        }

        // If all the children items support all SDKs, then we don't need to set the sdk on the group
        if (groupsItemsCombinedSDKs.length === config.validSdks.length) {
          return { ...details, sdk: undefined, items } as ScopedManifestGroup
        }

        // Use the computed children SDKs - this takes precedence over any inherited SDK from parent
        // This ensures folders like "App Router" get SDK scoping based on their children's frontmatter
        return {
          ...details,
          sdk: groupsItemsCombinedSDKs,
          items,
        } as ScopedManifestGroup
      },
      (item, error) => {
        console.error('[DEBUG] Error processing item:', item.title)
        console.error(error)
        throw error
      },
    )

  const sdkScopedManifests: {
    key: string
    navigationType: NavigationType
    vfile: VFile
    rootSDK: SDK[] | undefined
    tree: Awaited<ReturnType<typeof deriveManifestFolderSDKs>>
  }[] = []

  for (const entry of sdkScopedManifestsFirstPass) {
    sdkScopedManifests.push({
      key: entry.key,
      navigationType: entry.navigationType,
      vfile: entry.vfile,
      rootSDK: entry.rootSDK,
      tree: await deriveManifestFolderSDKs(entry.tree, entry.rootSDK),
    })
  }
  console.info('✓ Applied manifest sdk scoping')

  abortSignal?.throwIfAborted()

  // <If /> validation checks a doc against every manifest item that points at it, so it needs
  // the union of every entry's items, not just the main manifest's.
  const flatSDKScopedManifest = sdkScopedManifests.flatMap(({ tree }) => flattenTree(tree))

  abortSignal?.throwIfAborted()

  const validatedPartials = await Promise.all(
    partials.map(async (partial) => {
      try {
        let node: Node | null = null
        const links: Set<string> = new Set()

        const inputFile = new VFile({ path: partial.vfile.path, value: partial.content })
        const processor = remark()
          .use(remarkFrontmatter)
          .use(remarkMdx)
          .use(remarkGfm)
          .use(
            validateLinks(config, routableDocsMap, partial.path, 'partials', (linkInPartial) => {
              links.add(linkInPartial)
            }),
          )
          .use(validateAnchorText(config, partial.path, 'partials'))
          .use(validateLinkTargets(config, partial.path, 'partials'))
          .use(validateProperNouns(config, partial.path, 'partials'))
          // Partials never reach parseInMarkdownFile's checkPrompts run, and the
          // per-page passes that see their embedded content don't report warnings
          // for every page — so a <Prompt> in a partial is validated here. The
          // src rewrite (update) still happens post-embed in the page passes.
          .use(
            checkPrompts(
              config,
              prompts,
              { filePath: partial.path },
              {
                reportWarnings: true,
                update: false,
                section: 'partials',
                pageScope: false,
              },
            ),
          )
        const tree = processor.parse(inputFile)
        node = await processor.run(tree, inputFile)

        if (node === null) {
          throw new Error(errorMessages['partial-parse-error'](partial.path))
        }

        return {
          ...partial,
          node: partial.node, // Use the embedded node (with nested includes)
          vfile: inputFile, // Use the vfile from validation
          links,
        }
      } catch (error) {
        console.error(`✗ Error validating partial: ${partial.path}`)
        throw error
      }
    }),
  )
  console.info(`✓ Validated all partials`)

  abortSignal?.throwIfAborted()

  const validatedTooltips = await Promise.all(
    tooltips.map(async (tooltip) => {
      if (config.tooltips === null) {
        throw new Error('Tooltips are not enabled')
      }

      const tooltipPath = `${config.tooltips.inputPathRelative}/${tooltip.path}`

      try {
        let node: Node | null = null
        const links: Set<string> = new Set()

        const processor = remark()
          .use(remarkMdx)
          .use(remarkGfm)
          .use(
            validateLinks(config, routableDocsMap, tooltipPath, 'tooltips', (linkInTooltip) => {
              links.add(linkInTooltip)
            }),
          )
          .use(validateAnchorText(config, tooltipPath, 'tooltips'))
          .use(validateLinkTargets(config, tooltipPath, 'tooltips'))
          .use(validateProperNouns(config, tooltipPath, 'tooltips'))
        const tree = processor.parse(tooltip.vfile)
        node = await processor.run(tree, tooltip.vfile)

        if (node === null) {
          throw new Error(errorMessages['tooltip-parse-error'](tooltip.path))
        }

        return {
          ...tooltip,
          vfile: tooltip.vfile,
          node: node as Node,
          links,
        }
      } catch (error) {
        console.error(`✗ Error validating tooltip: ${tooltip.path}`)
        throw error
      }
    }),
  )
  console.info(`✓ Validated all tooltips`)

  abortSignal?.throwIfAborted()

  const validatedTypedocsRaw = await Promise.all(
    typedocs.map(
      async (typedoc): Promise<(typeof typedoc & { vfile: unknown; node: Node; links: Set<string> }) | null> => {
        const filePath = path.join(config.typedocRelativePath, typedoc.path)

        try {
          let node: Node | null = null
          const links: Set<string> = new Set()

          const processor = remark()
            .use(remarkMdx)
            .use(remarkGfm)
            .use(
              validateLinks(config, routableDocsMap, filePath, 'typedoc', (linkInTypedoc) => {
                links.add(linkInTypedoc)
              }),
            )
            // Only on this MDX path, not the plain-remark fallback below — without
            // remark-mdx a trailing {{ target: '_blank' }} stays literal text, so the
            // plugin couldn't see annotations and would wrongly flag API reference
            // links as missing theirs.
            .use(validateLinkTargets(config, filePath, 'typedoc'))
          const tree = processor.parse(typedoc.vfile)
          node = await processor.run(tree, typedoc.vfile)

          if (node === null) {
            throw new Error(errorMessages['typedoc-parse-error'](typedoc.path))
          }

          return {
            ...typedoc,
            vfile: typedoc.vfile,
            node: node as Node,
            links,
          }
        } catch (error) {
          try {
            let node: Node | null = null
            const links: Set<string> = new Set()

            const processor = remark().use(
              validateLinks(config, docsMap, filePath, 'typedoc', (linkInTypedoc) => {
                links.add(linkInTypedoc)
              }),
            )
            const tree = processor.parse(typedoc.vfile)
            node = await processor.run(tree, typedoc.vfile)

            if (node === null) {
              throw new Error(errorMessages['typedoc-parse-error'](typedoc.path))
            }

            return {
              ...typedoc,
              vfile: typedoc.vfile,
              node: node as Node,
              links,
            }
          } catch (err) {
            if (config.flags.silenceTypedocErrors) return null
            console.error(err)
            throw new Error(errorMessages['typedoc-parse-error'](typedoc.path))
          }
        }
      },
    ),
  )
  const validatedTypedocs = validatedTypedocsRaw.filter((t): t is NonNullable<typeof t> => t !== null)
  console.info(`✓ Validated all typedocs`)

  abortSignal?.throwIfAborted()

  // Serializes a processed manifest tree in to the shape the site consumes: injects the :sdk:
  // token in to hrefs of sdk scoped docs and strips values that match the manifest defaults.
  // Serializes a processed manifest tree in to the shape the site consumes. `rootSDK`, when
  // given, is the set of SDKs this entry can render for, and an emitted `sdk` array never names an
  // SDK outside it. The default entry passes its derived scope (every SDK without a
  // manifest.<sdk>.json): before hydration that tree's arrays drive CSS visibility, so a doc that
  // also declares a mobile SDK must not surface in the sectioned tree for a mobile reader. Keyed
  // entries pass nothing; they only ever render for their own SDK, and their arrays keep the
  // doc's full scope (frontmatter stamping stays visible in the output).
  const serializeManifest = (
    items: Awaited<ReturnType<typeof deriveManifestFolderSDKs>>,
    rootSDK: SDK[] | undefined,
  ) => {
    const restrict = <T extends SDK[] | undefined>(list: T): T =>
      (rootSDK === undefined || list === undefined ? list : list.filter((sdk) => rootSDK.includes(sdk))) as T

    return traverseTree(
      { items },
      async (item) => {
        const doc = docsMap.get(item.href)

        // Everything the doc renders for decides the href shape; what this entry emits is the
        // subset it can render.
        const docSDKs = [...(doc?.frontmatter?.sdk ?? []), ...(doc?.distinctSDKVariants ?? [])]
        const sdks = restrict(docSDKs)

        const injectSDK =
          docSDKs.length >= 1 &&
          !item.href.endsWith(`/${docSDKs[0]}`) &&
          !item.href.includes(`/${docSDKs[0]}/`) &&
          // Don't inject SDK scoping for documents that only support one SDK
          docSDKs.length > 1

        if (injectSDK) {
          const base = {
            href: scopeHref(item.href, ':sdk:'),
            tag: item.tag,
            maintainer: item.maintainer,
            wrap: item.wrap === config.manifestOptions.wrapDefault ? undefined : item.wrap,
            icon: item.icon,
            target: item.target,
          }

          // Group the SDKs this item renders for by the sidenav label each resolves to: the
          // variant file's navTitle, else the base file's navTitle for the SDKs it renders, else
          // the manifest title. One dist item per label; the manifest-title group first, then the
          // rest in validSdks order. Only one is visible in any view, so order is for determinism.
          const labelSDKs = new Map<string, SDK[]>()
          for (const sdk of config.validSdks) {
            if (!sdks.includes(sdk)) continue
            const rendered =
              (doc?.distinctSDKVariants?.includes(sdk) ? docsMap.get(`${item.href}.${sdk}`) : undefined) ?? doc
            const label = rendered?.frontmatter?.navTitle ?? item.title
            labelSDKs.set(label, [...(labelSDKs.get(label) ?? []), sdk])
          }

          const ordered = [
            ...(labelSDKs.has(item.title) ? [[item.title, labelSDKs.get(item.title)!] as const] : []),
            ...[...labelSDKs].filter(([label]) => label !== item.title),
          ]

          if (ordered.length === 1) {
            const [title] = ordered[0]
            // `sdks`, not the subset: a single-label item keeps its existing array verbatim, so
            // unchanged pages serialize identically.
            return { title, ...base, sdk: sdks }
          }

          return ordered.map(([title, subset]) => ({ title, ...base, sdk: subset }))
        }

        return {
          title: item.title,
          href: item.href,
          tag: item.tag,
          maintainer: item.maintainer,
          wrap: item.wrap === config.manifestOptions.wrapDefault ? undefined : item.wrap,
          icon: item.icon,
          target: item.target,
          sdk: restrict(item.sdk),
        }
      },
      // @ts-expect-error - This traverseTree function might just be the death of me
      async (group) => ({
        title: group.title,
        topNav: group.topNav,
        tag: group.tag,
        maintainer: group.maintainer,
        wrap: group.wrap === config.manifestOptions.wrapDefault ? undefined : group.wrap,
        icon: group.icon,
        hideTitle: group.hideTitle === config.manifestOptions.hideTitleDefault ? undefined : group.hideTitle,
        sdk: restrict(group.sdk),
        items: group.items,
      }),
    )
  }

  // The site renders at most two levels of section: `ActiveSection` in the docs app is
  // `[string] | [string, string]`, so a third level of `topNav` nesting would emit sections
  // nothing can ever select, and every item under them would be unreachable.
  const MAX_TOP_NAV_DEPTH = 2

  // Fields a `topNav` group carries that a section does not — `buildSections` copies only
  // title/icon/sdk on to a section, so any of these authored on a lifted group is silently lost.
  const SECTION_STRIPPED_FIELDS = ['tag', 'maintainer', 'wrap', 'hideTitle'] as const

  const isTopNavGroup = (item: unknown): boolean =>
    typeof item === 'object' && item !== null && 'items' in item && 'topNav' in item && item.topNav === true

  // Lifts the `topNav: true` groups of a sectioned navigation in to explicit sections, recursing
  // when a section's own children are topNav groups. `topNav` itself is never emitted.
  //
  // Everything this drops or strips is reported rather than silently discarded: the generator is
  // the only place that can see the difference between what was authored and what ships.
  const buildSections = (
    items: Awaited<ReturnType<typeof serializeManifest>>,
    vfile: VFile,
    depth: number = 1,
  ): { title: string; icon: unknown; sdk: unknown; sections: any; items: any }[] => {
    // Only the root of a sectioned manifest drops its non-section children — deeper down they
    // are the section's own items.
    if (depth === 1) {
      for (const item of items) {
        if (isTopNavGroup(item)) continue
        safeMessage(config, vfile, String(vfile.path), 'docs', 'manifest-root-item-not-section', [item.title])
      }
    }

    return items
      .filter((item): item is Extract<typeof item, { items: any }> => isTopNavGroup(item))
      .map((item) => {
        const hasNestedTopNav = item.items.some((child: any) => isTopNavGroup(child))

        if (hasNestedTopNav && depth >= MAX_TOP_NAV_DEPTH) {
          throw new Error(errorMessages['manifest-top-nav-too-deep'](item.title, MAX_TOP_NAV_DEPTH))
        }

        const strippedFields = SECTION_STRIPPED_FIELDS.filter((field) => (item as any)[field] !== undefined)

        if (strippedFields.length > 0) {
          safeMessage(config, vfile, String(vfile.path), 'docs', 'manifest-section-fields-stripped', [
            item.title,
            [...strippedFields],
          ])
        }

        return {
          title: item.title,
          icon: item.icon,
          sdk: item.sdk,
          sections: hasNestedTopNav ? buildSections(item.items, vfile, depth + 1) : undefined,
          items: item.items.filter((child: any) => !('topNav' in child && child.topNav === true)),
        }
      })
  }

  // The navigation is keyed: `default` is the main manifest, and each manifest.<sdk>.json
  // becomes its own entry that replaces the navigation entirely while that SDK is active.
  const navigation: Record<string, unknown> = {}

  for (const entry of sdkScopedManifests) {
    const processed = await serializeManifest(entry.tree, entry.key === 'default' ? entry.rootSDK : undefined)

    navigation[entry.key] =
      entry.navigationType === 'sectioned'
        ? { type: 'sectioned', sections: buildSections(processed, entry.vfile) }
        : { type: 'flat', items: processed }
  }

  await writeFile(
    'manifest.json',
    JSON.stringify({
      flags: siteFlags,
      ...(docsNotInManifest.length > 0 ? { docsNotInManifest } : {}),
      navigation,
    }),
  )

  abortSignal?.throwIfAborted()

  const cachedCoreDocsSize = store.coreDocs.size
  const coreDocs = await Promise.all(
    docsArray.map(async (doc) => {
      const foundLinks: Set<string> = new Set()
      const foundPartials: Set<string> = new Set()
      const foundTypedocs: Set<string> = new Set()
      const foundTooltips: Set<string> = new Set()

      const sdks = [...(doc.sdk ?? []), ...(doc.distinctSDKVariants ?? [])]

      const vfile = await coreDocCache(doc.file.filePath, async () =>
        remark()
          .use(remarkFrontmatter)
          .use(remarkMdx)
          .use(remarkGfm)
          .use(
            validateLinks(
              config,
              routableDocsMap,
              doc.file.filePath,
              'docs',
              (link) => {
                foundLinks.add(link)
              },
              doc.file.href,
            ),
          )
          .use(validateAnchorText(config, doc.file.filePath, 'docs'))
          .use(validateLinkTargets(config, doc.file.filePath, 'docs'))
          .use(
            validateProperNouns(config, doc.file.filePath, 'docs', {
              skip: apiErrorFilePaths.has(doc.file.filePath),
            }),
          )
          .use(
            checkPartials(config, validatedPartials, doc.file, { reportWarnings: false, embed: true }, (partial) => {
              foundPartials.add(partial)
            }),
          )
          .use(
            checkTypedoc(
              config,
              validatedTypedocs,
              doc.file.filePath,
              { reportWarnings: false, embed: true },
              (typedoc) => {
                foundTypedocs.add(typedoc)
              },
            ),
          )
          .use(
            checkTooltips(config, validatedTooltips, doc.file, { reportWarnings: false, embed: true }, (tooltip) => {
              foundTooltips.add(tooltip)
            }),
          )
          // The only pass that sees every page with its partials embedded — the
          // page-scope prompt rules (one replace prompt, no orphan primitives)
          // are judged here on the composed tree.
          .use(checkPrompts(config, prompts, doc.file, { reportWarnings: false, update: true, pageScope: true }))
          // Variant-aware hash validation for unscoped docs, which render for every
          // SDK. Runs after the embed plugins so links inside partials/typedocs/
          // tooltips are seen. Scoped docs pass an empty list — the SDK output pass
          // below validates those against their one target SDK.
          .use(
            validateLinks(
              config,
              routableDocsMap,
              doc.file.filePath,
              'docs',
              undefined,
              doc.file.href,
              doc.sdk === undefined ? config.validSdks : [],
            ),
          )
          .use(
            embedLinks(
              config,
              routableDocsMap,
              sdks,
              (link) => {
                foundLinks.add(link)
              },
              doc.file.href,
              undefined, // No target SDK for core documents
            ),
          )
          .use(validateIfComponents(config, doc.file.filePath, doc, flatSDKScopedManifest))
          .use(
            insertFrontmatter({
              lastUpdated: (await getCommitDate(doc.file.fullFilePath))?.toISOString() ?? undefined,
              sdkScoped: 'false',
              canonical: doc.file.href.replace('/index', ''),
              sourceFile: doc.file.sourceFile ?? `/docs/${doc.file.filePathInDocsFolder}`,
            }),
          )
          .process(doc.vfile),
      )

      const partialsLinks = validatedPartials
        .filter((partial) => foundPartials.has(`_partials/${partial.path}`))
        .reduce((acc, { links }) => new Set([...acc, ...links]), foundPartials)

      const typedocsLinks = validatedTypedocs
        .filter((typedoc) => foundTypedocs.has(typedoc.path))
        .reduce((acc, { links }) => new Set([...acc, ...links]), foundTypedocs)

      const tooltipsLinks = validatedTooltips
        .filter((tooltip) => foundTooltips.has(tooltip.path))
        .reduce((acc, { links }) => new Set([...acc, ...links]), foundTooltips)

      const allLinks = new Set([...foundLinks, ...partialsLinks, ...typedocsLinks, ...tooltipsLinks])

      allLinks.forEach((link) => {
        markDirty(doc.file.filePath, link)
      })

      return { ...doc, vfile }
    }),
  )
  console.info(`✓ Validated all core docs (${cachedCoreDocsSize} cached)`)

  abortSignal?.throwIfAborted()

  await Promise.all(
    coreDocs.map(async (doc) => {
      // Skip SDK variant files (e.g., file.react.mdx, file.nextjs.mdx) - they should not be written as standalone files
      if (VALID_SDKS.some((sdk) => doc.file.filePathInDocsFolder.endsWith(`.${sdk}.mdx`))) {
        return
      }

      if (isValidSdk(config)(doc.file.filePathInDocsFolder.split('/')[0])) {
        if (!shouldIgnoreWarning(config, doc.file.filePath, 'docs', 'sdk-path-conflict')) {
          throw new Error(errorMessages['sdk-path-conflict'](doc.file.href, doc.file.filePathInDocsFolder))
        }
      }

      if (doc.sdk !== undefined) {
        // Check if the href already contains an SDK name (e.g., /docs/references/react/guide contains 'react')
        const hrefSegments = doc.file.href.split('/')
        const sdks = [...(doc.sdk ?? []), ...(doc.distinctSDKVariants ?? [])]
        const hrefAlreadyContainsSdk = sdks.some((sdk) => hrefSegments.includes(sdk))

        // Check if this document only supports one SDK (regardless of how many SDKs are available overall)
        // If a document only supports one SDK, there's no choice to be made, so no redirect page needed
        const isSingleSdkDocument = sdks.length === 1

        // Only create a redirect page if:
        // 1. The href doesn't already contain the SDK name, AND
        // 2. It's not a single SDK scenario (where there's no choice to be made)
        const needsRedirectPage = !hrefAlreadyContainsSdk && !isSingleSdkDocument

        if (needsRedirectPage) {
          // This is a sdk specific doc with multiple options, so we want to put a landing page here to redirect the user to a doc customized to their sdk.

          // get the same canonical value as the doc
          const hrefSegments = doc.file.href.split('/')
          const hrefAlreadyContainsSdk = sdks.some((sdk) => hrefSegments.includes(sdk))
          const isSingleSdkDocument = sdks.length === 1

          const canonical =
            hrefAlreadyContainsSdk || isSingleSdkDocument
              ? doc.file.href
              : scopeHrefToSDK(config)(doc.file.href, ':sdk:')

          await writeFile(
            doc.file.filePathInDocsFolder,
            `---
${yaml.stringify({
  metadata: { title: doc.frontmatter.title },
  description: doc.frontmatter.description,
  tag: doc.frontmatter.tag,
  maintainer: doc.frontmatter.maintainer,
  template: 'wide',
  redirectPage: 'true',
  availableSdks: sdks.join(','),
  notAvailableSdks: config.validSdks.filter((sdk) => !sdks?.includes(sdk)).join(','),
  search: { exclude: true },
  canonical: canonical.replace('/index', ''),
})}---
<SDKDocRedirectPage title="${doc.frontmatter.title}"${doc.frontmatter.description ? ` description="${doc.frontmatter.description}" ` : ' '}href="${scopeHrefToSDK(config)(doc.file.href, ':sdk:')}" sdks={${JSON.stringify(sdks)}} />`,
          )
        } else {
          // All SDK documents (single and multi) will be processed in the SDK-specific loop below
        }
      } else {
        await writeFile(doc.file.filePathInDocsFolder, typedocTableSpecialCharacters.decode(doc.vfile.value as string))
      }
    }),
  )

  console.info(`✓ Wrote out all core docs (${coreDocs.length} total)`)

  abortSignal?.throwIfAborted()

  const sdkSpecificVFiles = await Promise.all(
    config.validSdks.map(async (targetSdk) => {
      const vFiles = await Promise.all(
        docsArray.map(async (doc) => {
          if (doc.sdk === undefined) return null // skip core docs

          // skip docs that are not for the target sdk
          if (doc.sdk.includes(targetSdk) === false && doc.distinctSDKVariants?.includes(targetSdk) === false)
            return null

          // Don't write out files that end in .{sdk}.mdx
          if (doc.file.filePathInDocsFolder.endsWith(`.${targetSdk}.mdx`)) return null

          // if the doc has distinct version, we want to use those instead of the "generic" sdk scoped version
          const { fileContent, sourceFile, sourceNode } = (() => {
            if (doc.distinctSDKVariants?.includes(targetSdk)) {
              const distinctSDKVariant = docsMap.get(`${doc.file.href}.${targetSdk}`)

              if (distinctSDKVariant !== undefined) {
                return {
                  fileContent: distinctSDKVariant.fileContent,
                  sourceFile:
                    distinctSDKVariant.file.sourceFile ?? `/docs/${distinctSDKVariant.file.filePathInDocsFolder}`,
                  sourceNode: distinctSDKVariant.node,
                }
              }
            }
            return {
              fileContent: doc.fileContent,
              sourceFile: doc.file.sourceFile ?? `/docs/${doc.file.filePathInDocsFolder}`,
              sourceNode: doc.node,
            }
          })()
          const sdks = [...(doc.sdk ?? []), ...(doc.distinctSDKVariants ?? [])]

          const hrefSegments = doc.file.href.split('/')
          const hrefAlreadyContainsSdk = sdks.some((sdk) => hrefSegments.includes(sdk))
          const isSingleSdkDocument = sdks.length === 1

          const canonical =
            hrefAlreadyContainsSdk || isSingleSdkDocument
              ? doc.file.href
              : scopeHrefToSDK(config)(doc.file.href, ':sdk:')

          const vfile = await scopedDocCache(targetSdk, doc.file.filePath, async () => {
            const processor = remark()
              .use(remarkFrontmatter)
              .use(remarkMdx)
              .use(remarkGfm)
              .use(validateLinks(config, routableDocsMap, doc.file.filePath, 'docs', undefined, doc.file.href))
              .use(checkPartials(config, partials, doc.file, { reportWarnings: true, embed: true }))
              .use(checkTypedoc(config, typedocs, doc.file.filePath, { reportWarnings: true, embed: true }))
              .use(checkTooltips(config, tooltips, doc.file, { reportWarnings: true, embed: true }))
              .use(checkPrompts(config, prompts, doc.file, { reportWarnings: true, update: true }))
              // Variant-aware hash validation. Runs after the embed plugins so links
              // inside partials/typedocs/tooltips are seen, and checks each link's
              // anchor against the linked doc's `targetSdk` variant instead of the
              // union of all variants (which the validateLinks call above uses).
              .use(
                validateLinks(config, routableDocsMap, doc.file.filePath, 'docs', undefined, doc.file.href, [
                  targetSdk,
                ]),
              )
              .use(embedLinks(config, routableDocsMap, sdks, undefined, doc.file.href, targetSdk))
              .use(filterOtherSDKsContentOut(config, doc.file.filePath, targetSdk))
              .use(validateUniqueHeadings(config, doc.file.filePath, 'docs'))
              .use(
                insertFrontmatter({
                  sdkScoped: 'true',
                  canonical: canonical.replace('/index', ''),
                  lastUpdated: (await getCommitDate(doc.file.fullFilePath))?.toISOString() ?? undefined,
                  sdk: sdks.join(', '),
                  availableSdks: sdks?.join(','),
                  notAvailableSdks: config.validSdks.filter((sdk) => !sdks?.includes(sdk)).join(','),
                  activeSdk: targetSdk,
                  sourceFile: sourceFile,
                }),
              )

            const inputFile = new VFile({ path: doc.file.filePath, value: fileContent })
            const tree = await processor.run(structuredClone(sourceNode) as Root, inputFile)
            inputFile.value = processor.stringify(tree as Root, inputFile)
            return inputFile
          })

          // For single SDK documents or documents with SDK already in path, write to root path
          if (hrefAlreadyContainsSdk || isSingleSdkDocument) {
            await writeFile(doc.file.filePathInDocsFolder, typedocTableSpecialCharacters.decode(vfile.value as string))
          } else {
            await writeSdkFile(
              targetSdk,
              doc.file.filePathInDocsFolder,
              typedocTableSpecialCharacters.decode(vfile.value as string),
            )
          }

          return vfile
        }),
      )

      const numberOfSdkSpecificDocs = vFiles.filter(Boolean).length

      if (numberOfSdkSpecificDocs > 0) {
        console.info(`✓ Wrote out ${numberOfSdkSpecificDocs} ${targetSdk} specific docs`)
      }

      return { targetSdk, vFiles }
    }),
  )

  abortSignal?.throwIfAborted()

  const docsWithOnlyIfComponents = docsArray.filter((doc) => doc.sdk === undefined && documentHasIfComponents(doc.node))
  const extractSDKsFromIfComponent = extractSDKsFromIfProp(config)

  const headingValidationVFiles: VFile[] = []

  for (const doc of docsWithOnlyIfComponents) {
    // Extract all SDK values from <If /> components
    const availableSDKs = new Set<SDK>()

    mdastVisit(doc.node, (node) => {
      const sdkProp = extractComponentPropValueFromNode(
        config,
        node,
        undefined,
        'If',
        'sdk',
        true,
        'docs',
        doc.file.filePath,
        stringSchema,
      )

      if (sdkProp === undefined) return

      const sdks = extractSDKsFromIfComponent(node, undefined, sdkProp, 'docs', doc.file.filePath)

      if (sdks === undefined) return

      sdks.forEach((sdk) => availableSDKs.add(sdk))
    })

    for (const sdk of availableSDKs) {
      const headingProcessor = remark()
        .use(remarkFrontmatter)
        .use(remarkMdx)
        .use(remarkGfm)
        // Re-embed partials/typedocs/tooltips so heading uniqueness is validated
        // against the fully embedded page (matching the core-docs pass), not just
        // the authored tree. Warnings are reported elsewhere, so silence them here.
        .use(checkPartials(config, validatedPartials, doc.file, { reportWarnings: false, embed: true }))
        .use(checkTypedoc(config, validatedTypedocs, doc.file.filePath, { reportWarnings: false, embed: true }))
        .use(checkTooltips(config, validatedTooltips, doc.file, { reportWarnings: false, embed: true }))
        .use(() => (inputTree) => {
          return mdastFilter(inputTree, (node) => {
            const sdkProp = extractComponentPropValueFromNode(
              config,
              node,
              undefined,
              'If',
              'sdk',
              false,
              'docs',
              doc.file.filePath,
              stringSchema,
            )
            if (!sdkProp) return true

            const ifSdks = extractSDKsFromIfComponent(node, undefined, sdkProp, 'docs', doc.file.filePath)

            if (!ifSdks) return true

            return ifSdks.includes(sdk)
          })
        })
        .use(validateUniqueHeadings(config, doc.file.filePath, 'docs'))

      const headingFile = new VFile({ path: doc.file.filePath, value: String(doc.vfile) })
      await headingProcessor.run(structuredClone(doc.node) as Root, headingFile)
      headingValidationVFiles.push(headingFile)
    }
  }

  abortSignal?.throwIfAborted()

  // Write directory.json with a flat list of all markdown files in dist, excluding partials
  const mdxFiles = await readdirp.promise(config.distTempPath, {
    type: 'files',
    fileFilter: '*.mdx',
    alwaysStat: false,
  })
  const mdxFilePaths = mdxFiles
    .map((entry) => entry.path.replace(backslashRegex, '/')) // Replace backslashes with forward slashes
    .filter((filePath) => !filePath.includes(config.partialsFolderName)) // Exclude partials
    .map((path) => {
      const slug = removeMdxSuffix(path)
        .replace(rootIndexRegex, '') // remove root index
        .replace(trailingIndexRegex, '') // remove /index from the end

      // Strip the trailing slash from baseDocsLink when the page is the root
      // index, so the canonical URL is `/docs` rather than `/docs/`.
      const base = slug === '' ? config.baseDocsLink.replace(trailingSlashRegex, '') : config.baseDocsLink

      return { path, url: `${base}${slug}` }
    })

  const promptInvariantVFiles = checkPromptInvariants(
    prompts,
    mdxFilePaths.map(({ url }) => url),
  )
  console.info('✓ Validated prompt invariants')

  await writeFile('directory.json', JSON.stringify(mdxFilePaths))

  console.info('✓ Wrote out directory.json')

  abortSignal?.throwIfAborted()

  // Source routes from mdxFilePaths (the physically emitted dist pages, same set directory.json
  // uses), not routableDocsMap. routableDocsMap is seeded from docsArray, which carries internal
  // `<page>.<sdk>` variant lookup keys (e.g. `/docs/quickstart.react`) that never resolve as URLs —
  // publishing them would tell downstream link validators that 404ing paths are valid. Each
  // route's heading anchors come from the doc that dist page was written from.
  const linkManifest = createDocsLinkManifest({
    routes: mdxFilePaths.map(({ path, url }) => ({ url, anchors: headingAnchorsForDistPage(config, docsMap, path) })),
    staticRedirects: staticCompactRedirects ?? {},
    dynamicRedirects: dynamicRedirects ?? [],
    generatedAt: new Date(),
    sourceRevision: config.sourceRevision,
  })

  await writeFile('links.json', JSON.stringify(linkManifest))

  console.info('✓ Wrote out links.json')

  abortSignal?.throwIfAborted()

  if (staticRedirects !== undefined && dynamicRedirects !== undefined) {
    await writeRedirects(config, { staticRedirects, staticCompactRedirects, dynamicRedirects, staticBloomFilter })
    console.info('✓ Wrote redirects to disk')
  }

  abortSignal?.throwIfAborted()

  if (prompts.length > 0) {
    await writePrompts(config, prompts)
    console.info(`✓ Wrote ${prompts.length} prompts to disk`)
  }

  abortSignal?.throwIfAborted()

  if (config.llms?.overviewPath) {
    const outputtedDocsFiles = listOutputDocsFiles(store.writtenFiles, mdxFilePaths)
    const llms = await generateLLMs(outputtedDocsFiles, config.validSdks)
    await writeFile(config.llms.overviewPath, llms)
  }

  abortSignal?.throwIfAborted()

  if (config.siteFlags) {
    await writeSiteFlags(config, siteFlags)
    console.info(`✓ Wrote ${Object.keys(siteFlags).length} site flags to disk`)
  }

  abortSignal?.throwIfAborted()

  const flatSdkSpecificVFiles = sdkSpecificVFiles
    .flatMap(({ vFiles }) => vFiles)
    .filter((item): item is NonNullable<typeof item> => item !== null)

  const coreVFiles = coreDocs.map((doc) => doc.vfile)
  const partialsVFiles = validatedPartials.map((partial) => partial.vfile)
  const tooltipsVFiles = validatedTooltips.map((tooltip) => tooltip.vfile)
  const typedocVFiles = validatedTypedocs.map((typedoc) => typedoc.vfile)

  // Deduplicate messages across VFiles that share the same file path.
  // The same doc can be processed multiple times (once as a core doc + once per SDK variant),
  // each producing its own VFile with the same warnings. Merge them into a single VFile per path
  // so warnings are only reported once.
  // When --silence-typedoc-errors is set, exclude typedoc vfiles so their warnings are not reported.
  const allVFiles = [
    ...coreVFiles,
    ...partialsVFiles,
    ...tooltipsVFiles,
    ...(config.flags.silenceTypedocErrors ? [] : typedocVFiles),
    ...flatSdkSpecificVFiles,
    manifestVfile,
    ...sdkManifests.map(({ vfile }) => vfile),
    ...headingValidationVFiles,
    ...promptInvariantVFiles,
  ]

  const deduplicatedVFiles: VFile[] = []
  const seenPaths = new Map<string, VFile>()

  for (const vfile of allVFiles) {
    // Normalize path: core VFiles use "docs/..." while SDK-specific use "/docs/..."
    const filePath = String(vfile.path ?? '').replace(missingLeadingSlashRegex, '/')
    const existing = seenPaths.get(filePath)

    if (!existing) {
      seenPaths.set(filePath, vfile)
      deduplicatedVFiles.push(vfile)
    } else {
      // Merge any new unique messages into the existing VFile
      const existingMessages = new Set(existing.messages.map((m) => `${m.message}:${m.line}:${m.column}`))
      for (const msg of vfile.messages) {
        const key = `${msg.message}:${msg.line}:${msg.column}`
        if (!existingMessages.has(key)) {
          existing.messages.push(msg)
          existingMessages.add(key)
        }
      }
    }
  }

  const warnings = reporter(deduplicatedVFiles, {
    quiet: true,
  })

  abortSignal?.throwIfAborted()

  // Copy over the public folder
  if (config.publicPath) {
    await fs.cp(config.publicPath, path.join(config.distTempPath, '_public'), { recursive: true })
  }

  abortSignal?.throwIfAborted()

  if (config.flags.watch) {
    // While in dev, we just want to symlink the new dist to the dist folder
    // This removes the issue that fs.cp can't replace a folder
    // We don't need to worry about the public folder because in dev clerk/clerk just looks in the original public folder
    await symlinkDir(config.distTempPath, config.distFinalPath, { overwrite: true })

    // Sometimes this symlink will move the current dist folder to .ignored_dist
    if (existsSync(`.ignored_dist`)) {
      console.info('✓ Removing .ignored_dist folder')
      await fs.rm(`.ignored_dist`, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    }
  } else if (process.env.VERCEL === '1') {
    // In vercel ci the temp dir and the final dir will be on separate partitions so fs.rename() will fail
    await fs.cp(config.distTempPath, config.distFinalPath, { recursive: true })
    // We don't need to worry about temp folders as the ci runner will be destroyed after this anyways
  } else {
    // During a standard build
    // Clear whatever is at dist: a real folder from a previous build, or a symlink left by
    // dev mode (`--watch` symlinks dist to a temp dir under `.dev-dist`; sessions preserve
    // each other's live target, but manual cleanup can still leave the link dangling).
    // `force` makes this a no-op when nothing is there, and rm never follows the link, so a
    // live dev symlink's target is left alone.
    // Don't gate this on existsSync() — it follows symlinks and reports false for a dangling
    // one, which skipped the removal and made the fs.cp below fail with ERR_FS_CP_DIR_TO_NON_DIR,
    // wedging every subsequent build in that checkout.
    await fs.rm(config.distFinalPath, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    // Copy over our new dist folder from temp
    await fs.cp(config.distTempPath, config.distFinalPath, { recursive: true })
    // Remove the temp dist folder
    await fs.rm(config.distTempPath, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }

  abortSignal?.throwIfAborted()

  return warnings
}
