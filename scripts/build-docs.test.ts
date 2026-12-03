import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { simpleGit } from 'simple-git'

import { describe, expect, onTestFinished, test, vi } from 'vitest'
import { build, getSDKVariantInfo } from './build-docs'
import { createConfig } from './lib/config'
import { getLastCommitDate } from './lib/getLastCommitDate'
import { createBlankStore, invalidateFile } from './lib/store'
import * as ioModule from './lib/io'

const tempConfig = {
  // Set to true to use local repo temp directory instead of system temp
  useLocalTemp: false,

  // Local temp directory path (relative to project root)
  localTempPath: './.temp-test',

  // Whether to preserve temp directories after tests
  // (helpful for debugging, but requires manual cleanup)
  preserveTemp: false,

  // Whether to setup a git repository in each test
  setupGit: false,
}

describe('getSDKVariantInfo', () => {
  test('removes only the trailing SDK variant suffix', () => {
    expect(getSDKVariantInfo('guides.react/example.react.mdx', '/docs/guides.react/example.react')).toEqual({
      sdk: 'react',
      baseHref: '/docs/guides.react/example',
    })
  })

  test('returns undefined for a regular docs file', () => {
    expect(getSDKVariantInfo('guides/example.mdx', '/docs/guides/example')).toBeUndefined()
  })

  test('does not strip a matching SDK substring unless it is the trailing suffix', () => {
    expect(getSDKVariantInfo('guides/example.react.mdx', '/docs/react/guides/example')).toBeUndefined()
  })
})

async function createTempFiles(
  files: { path: string; content: string }[],
  {
    tempDirectoryPrefix = 'clerk-docs-test-',
    preserveTemp = tempConfig.preserveTemp,
    useLocalTemp = tempConfig.useLocalTemp,
    setupGit = tempConfig.setupGit,
  } = {},
) {
  // Determine base directory for temp files
  let baseDir: string

  if (useLocalTemp) {
    // Use local directory in the repo
    baseDir = tempConfig.localTempPath
    await fs.mkdir(baseDir, { recursive: true })
  } else {
    // Use system temp directory
    baseDir = os.tmpdir()
  }

  // Create temp folder with unique name
  const tempDir = await fs.mkdtemp(path.join(baseDir, tempDirectoryPrefix))

  // Create all files
  for (const file of files) {
    // Ensure the directory exists
    const filePath = path.join(tempDir, file.path)
    const dirPath = path.dirname(filePath)

    await fs.mkdir(dirPath, { recursive: true })

    // Write the file
    await fs.writeFile(filePath, file.content)
  }

  const initialCommitDate = new Date()

  if (setupGit) {
    // Initialize git repository
    const git = simpleGit(tempDir)

    await git.init()

    // Locally set the git user config
    await git.addConfig('user.name', 'Test User')
    await git.addConfig('user.email', 'test@example.com')

    // Add all files to git
    await git.add('.')

    // Use a fixed date for the initial commit
    initialCommitDate.setMilliseconds(0) // git will drop off the milliseconds so if we don't do that then the times will miss-match
    await git.commit('Initial commit', undefined, {
      '--date': initialCommitDate.toISOString(),
    })
  }

  // Register cleanup unless preserveTemp is true
  if (!preserveTemp) {
    onTestFinished(async () => {
      try {
        await fs.rm(tempDir, { recursive: true, force: true })
      } catch (error) {
        console.warn(`Warning: Failed to clean up temp folder ${tempDir}:`, error)
      }
    })
  } else {
    // Log the location for manual inspection
    console.log(`Preserving temp directory for inspection: ${tempDir}`)
  }

  // Return useful helpers
  return {
    tempDir: path.join(tempDir, 'scripts'), // emulate that the base path is the scripts folder, to emulate __dirname
    pathJoin: (...paths: string[]) => path.join(tempDir, ...paths),

    // Get a list of all files in the temp directory
    listFiles: async (folderPath?: string) => {
      return (await treeDir(folderPath ? path.join(tempDir, folderPath) : tempDir)).sort() // ensure a consistent order for tests
    },

    // Read file contents
    readFile: async (filePath: string): Promise<string> => {
      return fs.readFile(path.join(tempDir, filePath), 'utf-8')
    },

    // Write file contents
    writeFile: async (filePath: string, content: string) => {
      return fs.writeFile(path.join(tempDir, filePath), content)
    },

    // Pass through the git instance incase we need to use it for something
    git: setupGit ? simpleGit(tempDir) : undefined,

    // Return the initial commit date
    initialCommitDate,
  }
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath)
    return true
  } catch {
    return false
  }
}

async function readFile(filePath: string): Promise<string> {
  return normalizeString(await fs.readFile(filePath, 'utf-8'))
}

function normalizeString(str: string): string {
  return str.replace(/\r\n/g, '\n').trim()
}

async function treeDir(baseDir: string) {
  const dirents = await fs.readdir(baseDir, { recursive: true, withFileTypes: true })
  return dirents
    .filter((dirent) => dirent.isFile()) // Only return files, not directories
    .map((dirent) => path.relative(baseDir, path.join(dirent.parentPath, dirent.name)))
}

const baseConfig = {
  sourceRevision: 'test-revision',
  dataPath: '../data',
  docsPath: '../docs',
  baseDocsLink: '/docs/',
  manifestPath: '../docs/manifest.json',
  partialsFolderName: '_partials',
  typedocPath: '../typedoc',
  distPath: '../dist',
  ignorePaths: [],
  ignoreLinks: [],
  ignoreWarnings: {
    docs: {},
    partials: {},
    typedoc: {},
    tooltips: {},
  },
  manifestOptions: {
    wrapDefault: true,
    hideTitleDefault: false,
  },
  flags: {
    skipGit: true,
    skipApiErrors: true,
  },
} satisfies Partial<Parameters<typeof createConfig>[0]>

describe('Basic Functionality', () => {
  test('Basic build test with simple files', async () => {
    // Create temp environment with minimal files array
    const { tempDir, pathJoin, initialCommitDate } = await createTempFiles(
      [
        {
          path: './docs/manifest.json',
          content: JSON.stringify({
            navigationType: 'sectioned',
            navigation: [
              { title: 'Section', topNav: true, items: [{ title: 'Simple Test', href: '/docs/simple-test' }] },
            ],
          }),
        },
        {
          path: './docs/simple-test.mdx',
          content: `---
title: Simple Test
description: This is a simple test page
---

## Simple Test Page

Testing with a simple page.`,
        },
      ],
      { setupGit: true },
    )

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['nextjs', 'react'],
        flags: {
          skipGit: false,
          skipApiErrors: true,
        },
      }),
    )

    expect(output).toBe('')

    expect(await fileExists(pathJoin('./dist/simple-test.mdx'))).toBe(true)
    expect(await readFile(pathJoin('./dist/simple-test.mdx'))).toBe(`---
title: Simple Test
description: This is a simple test page
lastUpdated: ${initialCommitDate.toISOString()}
sdkScoped: "false"
canonical: /docs/simple-test
sourceFile: /docs/simple-test.mdx
---

## Simple Test Page

Testing with a simple page.`)

    expect(await fileExists(pathJoin('./dist/manifest.json'))).toBe(true)
    expect(JSON.parse(await readFile(pathJoin('./dist/manifest.json')))).toEqual({
      flags: {},
      navigation: {
        default: {
          type: 'sectioned',
          sections: [{ title: 'Section', items: [{ title: 'Simple Test', href: '/docs/simple-test' }] }],
        },
      },
    })
  })

  test('Warning on missing description in frontmatter', async () => {
    // Create temp environment with minimal files array
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Simple Test', href: '/docs/simple-test' }],
        }),
      },
      {
        path: './docs/simple-test.mdx',
        content: `---
title: Simple Test
---

# Simple Test Page

Testing with a simple page.`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['nextjs', 'react'],
      }),
    )

    expect(output).toContain('warning Frontmatter should have a "description" property')
  })

  test('should ignore non-MDX files in the docs folder', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'MDX Doc', href: '/docs/mdx-doc' }],
        }),
      },
      {
        path: './docs/mdx-doc.mdx',
        content: `---
title: MDX Doc
---

# MDX Document`,
      },
      {
        path: './docs/non-mdx-file.txt',
        content: `This is a text file, not an MDX file.`,
      },
      {
        path: './docs/image.png',
        content: `fake image content`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    // Verify only MDX files were processed
    expect(await fileExists(pathJoin('./dist/mdx-doc.mdx'))).toBe(true)
    expect(await fileExists(pathJoin('./dist/non-mdx-file.txt'))).toBe(false)
    expect(await fileExists(pathJoin('./dist/image.png'))).toBe(false)
  })

  test('should copy over and process redirects', async () => {
    const { tempDir, readFile } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Guide', href: '/docs/guide' },
            { title: 'Plain', href: '/docs/plain' },
          ],
        }),
      },
      {
        path: './docs/guide.mdx',
        content: `---
title: Guide
sdk: react, nextjs
---

# Guide

## Shared

<If sdk="react">
  ## React only

  ## Options
</If>

<If sdk="nextjs">
  ## Options
</If>`,
      },
      {
        path: './docs/guide.expo.mdx',
        content: `---
title: Guide
---

# Expo guide

## Expo only`,
      },
      {
        path: './docs/plain.mdx',
        content: `---
title: Plain
---

No headings here.`,
      },
      {
        path: './redirects/static.json',
        content: JSON.stringify([
          {
            source: '/docs/page-1',
            destination: '/docs/page-2',
          },
          {
            source: '/docs/page-2',
            destination: '/docs/page-3',
          },
        ]),
      },
      {
        path: './redirects/dynamic.jsonc',
        content: JSON.stringify([
          {
            source: '/docs/login{/*path}',
            destination: '/docs/signin{/*path}',
            permanent: true,
          },
        ]),
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react', 'nextjs', 'expo'],
        redirects: {
          static: {
            inputPath: '../redirects/static.json',
            outputPath: '_redirects/static.json',
          },
          dynamic: {
            inputPath: '../redirects/dynamic.jsonc',
            outputPath: '_redirects/dynamic.jsonc',
          },
        },
      }),
    )

    expect(JSON.parse(await readFile('./dist/_redirects/static.json'))).toEqual({
      '/docs/page-1': {
        source: '/docs/page-1',
        destination: '/docs/page-3',
        permanent: true,
      },
      '/docs/page-2': {
        source: '/docs/page-2',
        destination: '/docs/page-3',
        permanent: true,
      },
    })
    expect(JSON.parse(await readFile('./dist/_redirects/dynamic.jsonc'))).toEqual([
      {
        source: '/docs/login{/*path}',
        destination: '/docs/signin{/*path}',
        permanent: true,
      },
    ])

    const links = JSON.parse(await readFile('./dist/links.json'))
    const directory = JSON.parse(await readFile('./dist/directory.json')) as Array<{ path: string; url: string }>

    // routes must be exactly the routable dist URLs — no internal `<page>.<sdk>` variant
    // lookup keys (e.g. `/docs/guide.react`), which are not real URLs and would 404.
    expect(Object.keys(links.routes)).toEqual([...new Set(directory.map(({ url }) => url))].sort())

    expect(links).toMatchObject({
      sourceRevision: 'test-revision',
      routes: {
        // The unscoped SDK-chooser page carries the union of every variant's anchors,
        // concrete per-SDK pages carry only the anchors their readers land on, and a
        // page with no headings is still listed so it can't be mistaken for a missing page.
        // "Options" repeats across mutually exclusive <If /> branches: every rendered page
        // has `options`, and none has the unfiltered slug counter's `options-2`.
        '/docs/guide': ['expo-guide', 'expo-only', 'guide', 'options', 'react-only', 'shared'],
        '/docs/react/guide': ['guide', 'options', 'react-only', 'shared'],
        '/docs/nextjs/guide': ['guide', 'options', 'shared'],
        '/docs/expo/guide': ['expo-guide', 'expo-only'],
        '/docs/plain': [],
      },
      redirects: {
        static: {
          '/docs/page-1': '/docs/page-3',
          '/docs/page-2': '/docs/page-3',
        },
        dynamic: [
          {
            source: '/docs/login{/*path}',
            destination: '/docs/signin{/*path}',
            permanent: true,
          },
        ],
      },
    })
    expect(new Date(links.generatedAt).toISOString()).toBe(links.generatedAt)
  })

  test('links.json keeps the unfiltered anchors of an unscoped doc that manifest scoping stamps', async () => {
    // An unscoped doc listed under a per-SDK manifest gets `sdk` stamped onto its docsMap copy,
    // but it's still emitted as one root page with every <If /> branch intact, and the site
    // assigns heading ids with one counter over that whole page. So a heading repeated across
    // mutually exclusive branches really renders as `options` and `options-2`, and the manifest
    // has to publish both rather than the per-SDK filtered union.
    const { tempDir, readFile } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Conditional', href: '/docs/conditional' }],
        }),
      },
      {
        path: './docs/manifest.expo.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Conditional', href: '/docs/conditional' }],
        }),
      },
      {
        path: './docs/conditional.mdx',
        content: `---
title: Conditional
---

<If notSdk="expo">
  ## Options
</If>

<If sdk="expo">
  ## Options
</If>`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react', 'expo'],
      }),
    )

    const links = JSON.parse(await readFile('./dist/links.json'))

    expect(links.routes).toEqual({ '/docs/conditional': ['options', 'options-2'] })
  })
})

describe('Manifest Validation', () => {
  test('should fail build with completely malformed manifest JSON', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: '{invalid json structure',
      },
      {
        path: './docs/simple-test.mdx',
        content: `---
title: Simple Test
---

# Simple Test`,
      },
    ])

    const promise = build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    await expect(promise).rejects.toThrow('Failed to parse manifest:')
  })

  test('should apply manifest options (wrapDefault, hideTitleDefault) correctly', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'sectioned',
          navigation: [
            {
              title: 'Section',
              topNav: true,
              items: [
                {
                  title: 'Group One',
                  items: [{ title: 'Item One', href: '/docs/item-one' }],
                  wrap: true,
                  hideTitle: false,
                },
                {
                  title: 'Group Two',
                  items: [{ title: 'Item Two', href: '/docs/item-two' }],
                  wrap: true,
                  hideTitle: true,
                },
                {
                  title: 'Group Three',
                  items: [{ title: 'Item Three', href: '/docs/item-three' }],
                  wrap: false,
                  hideTitle: false,
                },
                {
                  title: 'Group Four',
                  items: [{ title: 'Item Four', href: '/docs/item-four' }],
                  wrap: false,
                  hideTitle: true,
                },
              ],
            },
          ],
        }),
      },
      { path: './docs/item-one.mdx', content: `---\ntitle: Item One\n---\nItem One` },
      { path: './docs/item-two.mdx', content: `---\ntitle: Item Two\n---\nItem Two` },
      { path: './docs/item-three.mdx', content: `---\ntitle: Item Three\n---\nItem Three` },
      { path: './docs/item-four.mdx', content: `---\ntitle: Item Four\n---\nItem Four` },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['nextjs'],
        manifestOptions: {
          wrapDefault: false,
          hideTitleDefault: false,
        },
      }),
    )

    const manifest = JSON.parse(await readFile(pathJoin('./dist/manifest.json')))
    const groups = manifest.navigation.default.sections[0].items

    expect(groups[0].wrap).toBe(true)
    expect(groups[0].hideTitle).toBe(undefined)

    expect(groups[1].wrap).toBe(true)
    expect(groups[1].hideTitle).toBe(true)

    expect(groups[2].wrap).toBe(undefined)
    expect(groups[2].hideTitle).toBe(undefined)

    expect(groups[3].wrap).toBe(undefined)
    expect(groups[3].hideTitle).toBe(true)
  })

  test('Setting the sdk on an item should not bubble up if siblings are core docs', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'sectioned',
          navigation: [
            {
              title: 'Section',
              topNav: true,
              items: [
                {
                  title: 'Group',
                  items: [
                    { title: 'Item 1', href: '/docs/item-1' },
                    { title: 'Item 2', href: '/docs/item-2' },
                  ],
                },
              ],
            },
          ],
        }),
      },
      {
        path: './docs/item-1.mdx',
        content: `---
title: Item 1
sdk: expressjs, fastify
---

# Item 1`,
      },
      {
        path: './docs/item-2.mdx',
        content: `---
title: Item 2
---

# Item 2`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['expressjs', 'fastify', 'nextjs', 'react'],
      }),
    )

    // Check manifest
    const manifest = JSON.parse(await readFile(pathJoin('./dist/manifest.json')))

    expect(manifest).toEqual({
      flags: {},
      navigation: {
        default: {
          type: 'sectioned',
          sections: [
            {
              title: 'Section',
              items: [
                {
                  title: 'Group',
                  items: [
                    { title: 'Item 1', sdk: ['expressjs', 'fastify'], href: '/docs/:sdk:/item-1' },
                    { title: 'Item 2', href: '/docs/item-2' },
                  ],
                },
              ],
            },
          ],
        },
      },
    })
  })

  test('should properly inherit SDK filtering from child items up to parent groups', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'sectioned',
          navigation: [
            {
              title: 'Section',
              topNav: true,
              items: [
                {
                  title: 'SDK Group',
                  items: [
                    {
                      title: 'Sub Group',
                      items: [
                        { title: 'SDK Item', href: '/docs/sdk-item' },
                        { title: 'Nested Group', items: [{ title: 'Nested Item', href: '/docs/nested-item' }] },
                      ],
                    },
                  ],
                },
                {
                  title: 'Generic Group',
                  items: [
                    {
                      title: 'Sub Group',
                      items: [{ title: 'Generic Item', href: '/docs/generic-item' }],
                    },
                  ],
                },
                {
                  title: 'Vue Group',
                  items: [
                    {
                      title: 'Sub Group',
                      items: [{ title: 'Vue Item', href: '/docs/vue-item' }],
                    },
                  ],
                },
              ],
            },
          ],
        }),
      },
      {
        path: './docs/sdk-item.mdx',
        content: `---\ntitle: SDK Item\nsdk: react\n---\nSDK specific content`,
      },
      {
        path: './docs/nested-item.mdx',
        content: `---\ntitle: Nested Item\nsdk: nextjs\n---\nNested SDK specific content`,
      },
      {
        path: './docs/generic-item.mdx',
        content: `---\ntitle: Generic Item\n---\nGeneric content`,
      },
      {
        path: './docs/vue-item.mdx',
        content: `---\ntitle: Vue Item\nsdk: vue\n---\nVue specific content`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['nextjs', 'react', 'vue'],
      }),
    )

    // Check manifest
    const manifest = JSON.parse(await readFile(pathJoin('./dist/manifest.json')))

    expect(manifest).toEqual({
      flags: {},
      navigation: {
        default: {
          type: 'sectioned',
          sections: [
            {
              title: 'Section',
              items: [
                {
                  title: 'SDK Group',
                  sdk: ['react', 'nextjs'],
                  items: [
                    {
                      title: 'Sub Group',
                      sdk: ['react', 'nextjs'],
                      items: [
                        { title: 'SDK Item', sdk: ['react'], href: '/docs/sdk-item' },
                        {
                          title: 'Nested Group',
                          sdk: ['nextjs'],
                          items: [{ title: 'Nested Item', sdk: ['nextjs'], href: '/docs/nested-item' }],
                        },
                      ],
                    },
                  ],
                },
                {
                  title: 'Generic Group',
                  items: [
                    {
                      title: 'Sub Group',
                      items: [{ title: 'Generic Item', href: '/docs/generic-item' }],
                    },
                  ],
                },
                {
                  title: 'Vue Group',
                  sdk: ['vue'],
                  items: [
                    {
                      title: 'Sub Group',
                      sdk: ['vue'],
                      items: [{ title: 'Vue Item', sdk: ['vue'], href: '/docs/vue-item' }],
                    },
                  ],
                },
              ],
            },
          ],
        },
      },
    })
  })

  test('Check link and hash in partial is valid', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Page 1', href: '/docs/page-1' },
            { title: 'Page 2', href: '/docs/page-2' },
          ],
        }),
      },
      {
        path: './docs/page-1.mdx',
        content: `---
title: Page 1
---

<Include src="_partials/links" />`,
      },
      {
        path: './docs/_partials/links.mdx',
        content: `[Page 2](/docs/page-2#my-heading)
[Page 2](/docs/page-3)`,
      },
      {
        path: './docs/page-2.mdx',
        content: `---
title: Page 2
---

test`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    expect(output).toContain(`warning Hash "my-heading" not found in /docs/page-2`)
    expect(output).toContain(
      `warning Matching file not found for path: /docs/page-3. Expected file to exist at /docs/page-3.mdx`,
    )
  })

  test("validates {{ target: '_blank' }} link annotations", async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Page 1', href: '/docs/page-1' },
            { title: 'Page 2', href: '/docs/page-2' },
          ],
        }),
      },
      {
        path: './docs/page-1.mdx',
        content: `---
title: Page 1
---

An internal docs link must not force a new tab: [Page 2](/docs/page-2){{ target: '_blank' }}.

Root-relative links outside /docs are internal too: [Core 2 announcement](/changelog/2024-04-19){{ target: '_blank' }}.

Same for an in-page link: [the heading](#some-heading){{ target: '_blank' }}.

An API reference link must open in a new tab: [Backend API](/docs/reference/backend-api).

Reference-style API links are resolved through their definition: [Users endpoint][bapi-users].

An external link's annotation is redundant: [Clerk](https://clerk.com){{ target: '_blank' }}.

These are all fine: [Page 2](/docs/page-2), [Frontend API](/docs/reference/frontend-api){{ target: '_blank' }},
[Get user](/docs/reference/backend-api/tag/users/GET/users){{ target: '_blank' }}, and [Clerk](https://clerk.com).

An annotation with no target is fine: [Page 2](/docs/page-2){{ id: 'custom' }}.

Target-like text inside another property is not a target: [Page 2](/docs/page-2){{ id: "target: '_blank'" }}.

Nor does it satisfy the requirement: [Platform API](/docs/reference/platform-api){{ id: "target: '_blank'" }}.

A space-separated trailing annotation binds to the paragraph, not the link: [Page 2](/docs/page-2) {{ target: '_blank' }}

## Some heading

test

[bapi-users]: /docs/reference/backend-api/tag/users/GET/users`,
      },
      {
        path: './docs/page-2.mdx',
        content: `---
title: Page 2
---

test`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    // Internal links (docs, other root-relative paths, and in-page hashes) must not
    // carry an explicit target.
    expect(output).toContain(`Internal link "Page 2" (/docs/page-2) has an explicit {{ target: '_blank' }}`)
    expect(output).toContain(
      `Internal link "Core 2 announcement" (/changelog/2024-04-19) has an explicit {{ target: '_blank' }}`,
    )
    expect(output).toContain(`Internal link "the heading" (#some-heading) has an explicit {{ target: '_blank' }}`)
    // API reference links must carry one — inline and reference-style alike.
    expect(output).toContain(
      `API reference link "Backend API" (/docs/reference/backend-api) is missing {{ target: '_blank' }}`,
    )
    expect(output).toContain(
      `API reference link "Users endpoint" (/docs/reference/backend-api/tag/users/GET/users) is missing {{ target: '_blank' }}`,
    )
    // External links must not carry one — MDXLink already opens them in a new tab.
    expect(output).toContain(`External link "Clerk" (https://clerk.com) has a redundant {{ target: '_blank' }}`)
    // Correct usage is left alone.
    expect(output).not.toContain(`Internal link "Page 2" (/docs/page-2) has an explicit {{ id: 'custom' }}`)
    expect(output).not.toContain(`"Frontend API"`)
    expect(output).not.toContain(`"Get user"`)
    // The annotation's actual target property decides, not target-like text inside
    // another property's string value: the decoy neither flags the internal link
    // (checked via the count below) nor satisfies the API reference requirement.
    expect(output).toContain(
      `API reference link "Platform API" (/docs/reference/platform-api) is missing {{ target: '_blank' }}`,
    )
    // The space-separated form attaches to the paragraph, not the link, so it is not flagged.
    const internalPageTwoFlags = output.match(/Internal link "Page 2"/g) ?? []
    expect(internalPageTwoFlags.length).toBe(1)
    // These are hard errors, not warnings.
    expect(output).not.toContain(`warning Internal link`)
    expect(output).not.toContain(`warning API reference link`)
    expect(output).not.toContain(`warning External link`)
  })

  test('warns on vague, non-descriptive link anchor text', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Page 1', href: '/docs/page-1' },
            { title: 'Page 2', href: '/docs/page-2' },
          ],
        }),
      },
      {
        path: './docs/page-1.mdx',
        content: `---
title: Page 1
---

Read the [migration guide](/docs/page-2) for details.

See [here](/docs/page-2), [this page](/docs/page-2), [this guide](/docs/page-2), and [learn more](https://clerk.com).

Wrapped emphasis and punctuation still match: [**Here.**](/docs/page-2)

A call to action swallowing keywords is also flagged: [Learn more about the widget](/docs/page-2).

CTA lead-ins are caught past non-space boundaries too: [Learn more: widgets](/docs/page-2), [Read more—widgets](/docs/page-2).

But a word that merely starts the same is fine: [learn moreover about widgets](/docs/page-2).

Reference-style links are checked as well: [this article][ref] and [this document][ref].

But moving it outside the link is fine: Learn more about [the widget](/docs/page-2).

[ref]: /docs/page-2`,
      },
      {
        path: './docs/page-2.mdx',
        content: `---
title: Page 2
---

test`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    // Vague anchors are flagged, case- and punctuation-insensitively.
    expect(output).toContain(`Link anchor text "here" is not descriptive`)
    expect(output).toContain(`Link anchor text "this page" is not descriptive`)
    expect(output).toContain(`Link anchor text "this guide" is not descriptive`)
    expect(output).toContain(`Link anchor text "learn more" is not descriptive`)
    expect(output).toContain(`Link anchor text "Here." is not descriptive`)
    // A call-to-action lead-in is flagged even when it swallows keywords.
    expect(output).toContain(`Link anchor text "Learn more about the widget" is not descriptive`)
    // ...including past colon/em-dash boundaries, not just a space.
    expect(output).toContain(`Link anchor text "Learn more: widgets" is not descriptive`)
    expect(output).toContain(`Link anchor text "Read more—widgets" is not descriptive`)
    // Reference-style links ([text][ref]) are checked, not just inline links. These
    // anchors appear only as reference links, so the assertions prove that support.
    expect(output).toContain(`Link anchor text "this article" is not descriptive`)
    expect(output).toContain(`Link anchor text "this document" is not descriptive`)
    // The reference link's destination is resolved from its definition — no malformed
    // empty "(link to )" is ever emitted.
    expect(output).not.toContain(`(link to )`)
    // Descriptive anchors are left alone, including the same link with the CTA moved out.
    expect(output).not.toContain(`Link anchor text "migration guide" is not descriptive`)
    expect(output).not.toContain(`Link anchor text "the widget" is not descriptive`)
    // A word that merely starts with a CTA lead-in ("learn moreover") is not flagged.
    expect(output).not.toContain(`Link anchor text "learn moreover about widgets" is not descriptive`)
    // These are hard errors, not warnings.
    expect(output).not.toContain(`warning Link anchor text`)
  })

  test('errors on lowercase Clerk feature proper nouns', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Page 1', href: '/docs/page-1' },
            { title: 'Manage membership requests', href: '/docs/page-2' },
            { title: '**Create role set** docs', href: '/docs/page-2' },
            { title: '``role set`` internals', href: '/docs/page-2' },
            { title: '```organization memberships`` guide', href: '/docs/page-2' },
            { title: '\\`clerk organization\\` basics', href: '/docs/page-2' },
            { title: '\\*\\*organization id\\*\\* notes', href: '/docs/page-2' },
          ],
        }),
      },
      {
        path: './docs/page-1.mdx',
        content: `---
title: Test organization domains
description: Verify Organization domain ownership in tests.
---

## Test organization domains

Create an agent task to test your authentication flows.

Users can send [organization invitations](/docs/page-2) to teammates.

Generic usage is left alone: your organization's directory service handles billing information.

Bold Dashboard UI labels are left alone: select **Create role set**.

Code is left alone: \`role set\` and

\`\`\`ts
const roleSets = 'role sets'
\`\`\`

A half-capitalized term is still flagged: approve the pending Membership request.

A soft-wrapped phrase is still flagged: schedule your agent
tasks to run nightly.

An all-caps plural is still plural: MEMBERSHIP REQUESTS need review.

Component-adjacent collocations are enforced too: open the organization switcher to change teams.

<Steps>
  1. Prose inside structural JSX wrappers is still validated: enable clerk billing for this application.
</Steps>

Correct casing is left alone: Agent Tasks, the active Organization, Organization domains, and Organization Membership Requests.`,
      },
      {
        path: './docs/page-2.mdx',
        content: `---
title: Page 2 \`role set\` usage
---

test`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    // Lowercase feature proper nouns are flagged in headings and body prose,
    // with the expectation matching the found phrase's plural form...
    expect(output).toContain(
      `Clerk feature name "organization domains" should be capitalized as "Organization domains"`,
    )
    expect(output).toContain(`Clerk feature name "agent task" should be capitalized as "Agent Task"`)
    // ...including link anchor text...
    expect(output).toContain(
      `Clerk feature name "organization invitations" should be capitalized as "Organization invitations"`,
    )
    // ...the frontmatter title (and description)...
    expect(output).toContain(
      `Clerk feature name "organization domains" in the frontmatter title should be capitalized as "Organization domains"`,
    )
    // ...and manifest nav titles.
    expect(output).toContain(
      `Clerk feature name "membership requests" in the manifest title "Manage membership requests" should be capitalized as "Membership Requests"`,
    )
    // A phrase soft-wrapped across a line break is still caught, reported with
    // its whitespace collapsed.
    expect(output).toContain(`Clerk feature name "agent tasks" should be capitalized as "Agent Tasks"`)
    // Plural detection is case-insensitive.
    expect(output).toContain(`Clerk feature name "MEMBERSHIP REQUESTS" should be capitalized as "Membership Requests"`)
    // Component-adjacent collocations (profile/switcher/slug) are enforced.
    expect(output).toContain(
      `Clerk feature name "organization switcher" should be capitalized as "Organization switcher"`,
    )
    // Prose inside structural JSX wrappers (<Steps>, <If>, <Tabs>, ...) is
    // validated — most docs prose lives inside them. Rendered-UI component
    // labels only occur in code fences, which are skipped by node type.
    expect(output).toContain(`Clerk feature name "clerk billing" should be capitalized as "Clerk Billing"`)
    // Mismatched backtick runs don't form a code span, so the phrase stays
    // visible text and is still flagged.
    expect(output).toContain(
      `Clerk feature name "organization memberships" in the manifest title "\`\`\`organization memberships\`\` guide" should be capitalized as "Organization memberships"`,
    )
    // Backslash-escaped backticks and asterisks render as literal characters,
    // so the phrase between them is visible text and is still flagged.
    expect(output).toContain(
      `Clerk feature name "clerk organization" in the manifest title "\\\`clerk organization\\\` basics" should be capitalized as "Clerk Organization"`,
    )
    expect(output).toContain(
      `Clerk feature name "organization id" in the manifest title "\\*\\*organization id\\*\\* notes" should be capitalized as "Organization ID"`,
    )
    // The styleguide's exceptions are honored: bold Dashboard UI labels, inline
    // code, and code blocks all contain "role set(s)" and none are flagged —
    // including the backticked frontmatter title and the bold manifest title,
    // where the exemptions apply textually rather than by node type.
    expect(output).not.toContain(`Clerk feature name "role set`)
    expect(output).not.toContain(`Clerk feature name "Create role set`)
    // Generic usage that doesn't form a feature collocation is left alone.
    expect(output).not.toContain(`Clerk feature name "billing information`)
    expect(output).not.toContain(`Clerk feature name "your organization`)
    // A half-capitalized term is still wrong casing.
    expect(output).toContain(`Clerk feature name "Membership request" should be capitalized as "Membership Request"`)
    // Correct casing is left alone.
    expect(output).not.toContain(`Clerk feature name "Agent Tasks"`)
    expect(output).not.toContain(`Clerk feature name "active Organization"`)
    expect(output).not.toContain(`Clerk feature name "Organization domains"`)
    // "Organization Membership Requests" satisfies both overlapping rules
    // (organization membership + membership request) — neither flags it.
    expect(output).not.toContain(`Clerk feature name "Organization Membership`)
    expect(output).not.toContain(`Clerk feature name "Membership Requests"`)
    // These are hard errors, not warnings.
    expect(output).not.toContain(`warning Clerk feature name`)
  })

  test('should process target="_blank" links in manifest correctly', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'sectioned',
          navigation: [
            {
              title: 'Section',
              topNav: true,
              items: [
                { title: 'Normal Link', href: '/docs/normal-link' },
                { title: 'External Link', href: 'https://example.com', target: '_blank' },
              ],
            },
          ],
        }),
      },
      {
        path: './docs/normal-link.mdx',
        content: `---
title: Normal Link
---

# Normal Link

This is a normal document.`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    // Check that the manifest contains the target="_blank" attribute
    const manifest = JSON.parse(await readFile(pathJoin('./dist/manifest.json')))
    expect(manifest).toEqual({
      flags: {},
      navigation: {
        default: {
          type: 'sectioned',
          sections: [
            {
              title: 'Section',
              items: [
                { title: 'Normal Link', href: '/docs/normal-link' },
                { title: 'External Link', href: 'https://example.com', target: '_blank' },
              ],
            },
          ],
        },
      },
    })
  })

  test('Should passthrough `topNav` property', async () => {
    const { tempDir, readFile } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'sectioned',
          navigation: [{ title: 'API Doc', topNav: true, items: [] }],
        }),
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: [],
      }),
    )

    expect(output).toBe('')
    expect(JSON.parse(await readFile('./docs/manifest.json')).navigation).toEqual([
      { title: 'API Doc', topNav: true, items: [] },
    ])
  })

  test('two levels of topNav nesting build in to nested sections without warning', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'sectioned',
          navigation: [
            {
              title: 'Reference',
              topNav: true,
              items: [
                {
                  title: 'SDK Reference',
                  topNav: true,
                  items: [{ title: 'Nested Page', href: '/docs/nested-page' }],
                },
                { title: 'Root Page', href: '/docs/root-page' },
              ],
            },
          ],
        }),
      },
      {
        path: './docs/nested-page.mdx',
        content: `---\ntitle: Nested Page\ndescription: A page inside a nested section\n---\n\nNested.`,
      },
      {
        path: './docs/root-page.mdx',
        content: `---\ntitle: Root Page\ndescription: A page inside the outer section\n---\n\nRoot.`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['nextjs'],
      }),
    )

    expect(output).toBe('')
    expect(JSON.parse(await readFile(pathJoin('./dist/manifest.json'))).navigation.default).toEqual({
      type: 'sectioned',
      sections: [
        {
          title: 'Reference',
          sections: [{ title: 'SDK Reference', items: [{ title: 'Nested Page', href: '/docs/nested-page' }] }],
          items: [{ title: 'Root Page', href: '/docs/root-page' }],
        },
      ],
    })
  })

  test('a third level of topNav nesting fails the build', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'sectioned',
          navigation: [
            {
              title: 'Level One',
              topNav: true,
              items: [
                {
                  title: 'Level Two',
                  topNav: true,
                  items: [
                    {
                      title: 'Level Three',
                      topNav: true,
                      items: [{ title: 'Unreachable Page', href: '/docs/unreachable-page' }],
                    },
                  ],
                },
              ],
            },
          ],
        }),
      },
      {
        path: './docs/unreachable-page.mdx',
        content: `---\ntitle: Unreachable Page\ndescription: Buried under a third section level\n---\n\nUnreachable.`,
      },
    ])

    const promise = build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['nextjs'],
      }),
    )

    // The site's ActiveSection is [string] | [string, string], so a third section level would
    // emit sections nothing can select — the generator is the only place that can catch it.
    await expect(promise).rejects.toThrow('Section "Level Two" nests "topNav": true groups more than 2 levels deep')
  })

  test('a root item that is not a topNav group warns that it is dropped', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'sectioned',
          navigation: [
            { title: 'Section', topNav: true, items: [{ title: 'In Section', href: '/docs/in-section' }] },
            { title: 'Stray Page', href: '/docs/stray-page' },
            { title: 'Stray Group', items: [{ title: 'Buried Page', href: '/docs/buried-page' }] },
          ],
        }),
      },
      {
        path: './docs/in-section.mdx',
        content: `---\ntitle: In Section\ndescription: Reachable through a section\n---\n\nIn section.`,
      },
      {
        path: './docs/stray-page.mdx',
        content: `---\ntitle: Stray Page\ndescription: Authored at the root of a sectioned manifest\n---\n\nStray.`,
      },
      {
        path: './docs/buried-page.mdx',
        content: `---\ntitle: Buried Page\ndescription: Inside a root group that is not a section\n---\n\nBuried.`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['nextjs'],
      }),
    )

    expect(output).toContain(
      '"Stray Page" sits at the root of a sectioned manifest but is not a "topNav": true group, so it is dropped from the built navigation',
    )
    expect(output).toContain('"Stray Group" sits at the root of a sectioned manifest')

    // The build still succeeds, and the dist confirms the warning is telling the truth.
    expect(JSON.parse(await readFile(pathJoin('./dist/manifest.json'))).navigation.default).toEqual({
      type: 'sectioned',
      sections: [{ title: 'Section', items: [{ title: 'In Section', href: '/docs/in-section' }] }],
    })
  })

  test('a lifted group warns about the fields a section cannot carry', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'sectioned',
          navigation: [
            {
              title: 'Section',
              topNav: true,
              tag: 'beta',
              maintainer: 'community',
              wrap: false,
              hideTitle: true,
              items: [{ title: 'Section Page', href: '/docs/section-page' }],
            },
          ],
        }),
      },
      {
        path: './docs/section-page.mdx',
        content: `---\ntitle: Section Page\ndescription: A page inside a decorated section\n---\n\nPage.`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['nextjs'],
      }),
    )

    expect(output).toContain('Section "Section" sets "tag", "maintainer", "wrap", "hideTitle"')

    expect(JSON.parse(await readFile(pathJoin('./dist/manifest.json'))).navigation.default).toEqual({
      type: 'sectioned',
      sections: [{ title: 'Section', items: [{ title: 'Section Page', href: '/docs/section-page' }] }],
    })
  })

  test('errors when a manifest item tag disagrees with the doc frontmatter tag', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'sectioned',
          navigation: [
            {
              title: 'Section',
              topNav: true,
              items: [{ title: 'Graduated Page', href: '/docs/graduated-page', tag: 'beta' }],
            },
          ],
        }),
      },
      {
        path: './docs/graduated-page.mdx',
        content: `---\ntitle: Graduated Page\ndescription: Frontmatter moved on, manifest did not\ntag: legacy\n---\n\nContent.`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['nextjs'],
      }),
    )

    expect(output).toMatch(/error\s+Manifest item "Graduated Page"/)
    expect(output).toContain(
      `Manifest item "Graduated Page" sets "tag": "beta" but /docs/graduated-page.mdx sets "tag": "legacy" in its frontmatter`,
    )
  })

  test('errors when a manifest item sets a tag but the doc frontmatter has none', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'sectioned',
          navigation: [
            {
              title: 'Section',
              topNav: true,
              items: [{ title: 'Stale Pill', href: '/docs/stale-pill', tag: 'beta' }],
            },
          ],
        }),
      },
      {
        path: './docs/stale-pill.mdx',
        content: `---\ntitle: Stale Pill\ndescription: Graduated from beta, manifest pill left behind\n---\n\nContent.`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['nextjs'],
      }),
    )

    expect(output).toMatch(/error\s+Manifest item "Stale Pill"/)
    expect(output).toContain(
      `Manifest item "Stale Pill" sets "tag": "beta" but /docs/stale-pill.mdx has no "tag" in its frontmatter`,
    )
  })

  test('errors when a manifest item maintainer disagrees with the doc frontmatter', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'sectioned',
          navigation: [
            {
              title: 'Section',
              topNav: true,
              items: [{ title: 'Adopted Page', href: '/docs/adopted-page', maintainer: 'community' }],
            },
          ],
        }),
      },
      {
        path: './docs/adopted-page.mdx',
        content: `---\ntitle: Adopted Page\ndescription: Clerk adopted it, manifest still says community\n---\n\nContent.`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['nextjs'],
      }),
    )

    expect(output).toMatch(/error\s+Manifest item "Adopted Page"/)
    expect(output).toContain(
      `Manifest item "Adopted Page" sets "maintainer": "community" but /docs/adopted-page.mdx has no "maintainer" in its frontmatter`,
    )
  })

  test('does not warn when manifest tag and maintainer match the frontmatter', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'sectioned',
          navigation: [
            {
              title: 'Section',
              topNav: true,
              items: [{ title: 'In Sync', href: '/docs/in-sync', tag: 'beta', maintainer: 'community' }],
            },
          ],
        }),
      },
      {
        path: './docs/in-sync.mdx',
        content: `---\ntitle: In Sync\ndescription: Manifest and frontmatter agree\ntag: beta\nmaintainer: community\n---\n\nContent.`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['nextjs'],
      }),
    )

    expect(output).toBe('')
  })

  test('does not warn when frontmatter sets a tag the manifest omits (sidenav opt-in)', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'sectioned',
          navigation: [
            {
              title: 'Section',
              topNav: true,
              items: [{ title: 'Quiet Page', href: '/docs/quiet-page' }],
            },
          ],
        }),
      },
      {
        path: './docs/quiet-page.mdx',
        content: `---\ntitle: Quiet Page\ndescription: Page pill without a sidenav pill, on purpose\ntag: experimental\n---\n\nContent.`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['nextjs'],
      }),
    )

    expect(output).toBe('')
  })

  test('errors when a shared-manifest tag matches the base doc but an SDK variant disagrees', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'sectioned',
          navigation: [
            {
              title: 'Section',
              topNav: true,
              items: [{ title: 'Quickstart', href: '/docs/quickstart', tag: 'beta' }],
            },
          ],
        }),
      },
      {
        path: './docs/quickstart.mdx',
        content: `---\ntitle: Quickstart\ndescription: The base variant, in beta\nsdk: nextjs\ntag: beta\n---\n\nContent.`,
      },
      {
        path: './docs/quickstart.react.mdx',
        content: `---\ntitle: Quickstart\ndescription: The React variant, already graduated\nsdk: react\n---\n\nContent.`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['nextjs', 'react'],
      }),
    )

    // The shared manifest's pill shows in every SDK view, so every variant the entry can render
    // has to agree with it — a React reader would see a beta sidenav pill on a graduated page.
    expect(output).toContain(
      `Manifest item "Quickstart" sets "tag": "beta" but /docs/quickstart.react.mdx has no "tag" in its frontmatter`,
    )
  })

  test('a status mismatch can be suppressed with the standard .mdx ignoreWarnings key', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'sectioned',
          navigation: [
            {
              title: 'Section',
              topNav: true,
              items: [{ title: 'Stale Pill', href: '/docs/stale-pill', tag: 'beta' }],
            },
          ],
        }),
      },
      {
        path: './docs/stale-pill.mdx',
        content: `---\ntitle: Stale Pill\ndescription: Suppressed while the graduation PR is in flight\n---\n\nContent.`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['nextjs'],
        ignoreWarnings: {
          ...baseConfig.ignoreWarnings,
          docs: { 'stale-pill.mdx': ['manifest-tag-frontmatter-mismatch'] },
        },
      }),
    )

    expect(output).toBe('')
  })

  test('does not check folder-level tags against their children', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'sectioned',
          navigation: [
            {
              title: 'Section',
              topNav: true,
              items: [
                {
                  title: 'Legacy APIs',
                  tag: 'legacy',
                  items: [{ title: 'Untagged Child', href: '/docs/untagged-child' }],
                },
              ],
            },
          ],
        }),
      },
      {
        path: './docs/untagged-child.mdx',
        content: `---\ntitle: Untagged Child\ndescription: A folder tag is an editorial statement, not an aggregate\n---\n\nContent.`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['nextjs'],
      }),
    )

    expect(output).toBe('')
  })

  test.each([
    [
      'the root object',
      { navigationType: 'flat', sdk: ['react'], navigation: [{ title: 'Page', href: '/docs/page' }] },
    ],
    ['a link', { navigationType: 'flat', navigation: [{ title: 'Page', href: '/docs/page', sdk: ['react'] }] }],
    [
      'a heading',
      {
        navigationType: 'flat',
        navigation: [
          { title: 'H', type: 'heading', sdk: ['react'] },
          { title: 'Page', href: '/docs/page' },
        ],
      },
    ],
    [
      'a group',
      {
        navigationType: 'flat',
        navigation: [{ title: 'G', sdk: ['react'], items: [{ title: 'Page', href: '/docs/page' }] }],
      },
    ],
  ])('an sdk property on %s in manifest.json fails the build', async (_where, manifest) => {
    const { tempDir } = await createTempFiles([
      { path: './docs/manifest.json', content: JSON.stringify(manifest) },
      { path: './docs/page.mdx', content: `---\ntitle: Page\ndescription: A page\n---\n\n# Page` },
    ])

    await expect(build(await createConfig({ ...baseConfig, basePath: tempDir, validSdks: ['react'] }))).rejects.toThrow(
      'Failed to parse manifest:',
    )
  })

  test('an sdk property in a manifest.<sdk>.json fails the build', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({ navigationType: 'flat', navigation: [{ title: 'Page', href: '/docs/page' }] }),
      },
      {
        path: './docs/manifest.ios.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Page', href: '/docs/page', sdk: ['ios'] }],
        }),
      },
      { path: './docs/page.mdx', content: `---\ntitle: Page\ndescription: A page\n---\n\n# Page` },
    ])

    await expect(
      build(await createConfig({ ...baseConfig, basePath: tempDir, validSdks: ['react', 'ios'] })),
    ).rejects.toThrow('Failed to parse manifest:')
  })
})

describe('SDK Processing', () => {
  test('Two Docs, each grouped by a different SDK', async () => {
    // Create temp environment with minimal files array
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'sectioned',
          navigation: [
            {
              title: 'Section',
              topNav: true,
              items: [
                {
                  title: 'React',
                  items: [{ title: 'Quickstart', href: '/docs/quickstart/react' }],
                },
                {
                  title: 'Vue',
                  items: [{ title: 'Quickstart', href: '/docs/quickstart/vue' }],
                },
              ],
            },
          ],
        }),
      },
      {
        path: './docs/quickstart/react.mdx',
        content: `---
title: Quickstart
sdk: react
---

# React Quickstart`,
      },
      {
        path: './docs/quickstart/vue.mdx',
        content: `---
title: Quickstart
sdk: vue
---

# Vue Quickstart`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react', 'vue'],
      }),
    )

    expect(await fileExists(pathJoin('./dist/manifest.json'))).toBe(true)
    expect(JSON.parse(await readFile(pathJoin('./dist/manifest.json')))).toEqual({
      flags: {},
      navigation: {
        default: {
          type: 'sectioned',
          sections: [
            {
              title: 'Section',
              items: [
                {
                  title: 'React',
                  sdk: ['react'],
                  items: [{ title: 'Quickstart', href: '/docs/quickstart/react', sdk: ['react'] }],
                },
                {
                  title: 'Vue',
                  sdk: ['vue'],
                  items: [{ title: 'Quickstart', href: '/docs/quickstart/vue', sdk: ['vue'] }],
                },
              ],
            },
          ],
        },
      },
    })

    expect(JSON.parse(await readFile(pathJoin('./dist/directory.json')))).toEqual([
      { path: 'quickstart/react.mdx', url: '/docs/quickstart/react' },
      { path: 'quickstart/vue.mdx', url: '/docs/quickstart/vue' },
    ])

    const distFiles = await treeDir(pathJoin('./dist'))

    expect(distFiles.length).toBe(5)
    expect(distFiles).toContain('manifest.json')
    expect(distFiles).toContain('directory.json')
    expect(distFiles).toContain('links.json')
    expect(distFiles).toContain('quickstart/vue.mdx')
    expect(distFiles).toContain('quickstart/react.mdx')
  })

  test('3 sdks in frontmatter generates 3 variants', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'sectioned',
          navigation: [
            { title: 'Section', topNav: true, items: [{ title: 'Simple Test', href: '/docs/simple-test' }] },
          ],
        }),
      },
      {
        path: './docs/simple-test.mdx',
        content: `---
title: Simple Test
sdk: react, vue, astro
---

# Simple Test Page

Testing with a simple page.`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react', 'vue', 'astro'],
      }),
    )

    expect(JSON.parse(await readFile(pathJoin('./dist/manifest.json')))).toEqual({
      flags: {},
      navigation: {
        default: {
          type: 'sectioned',
          sections: [
            {
              title: 'Section',
              items: [{ title: 'Simple Test', href: '/docs/:sdk:/simple-test', sdk: ['react', 'vue', 'astro'] }],
            },
          ],
        },
      },
    })

    expect(JSON.parse(await readFile(pathJoin('./dist/directory.json')))).toEqual([
      { path: 'simple-test.mdx', url: '/docs/simple-test' },
      { path: 'vue/simple-test.mdx', url: '/docs/vue/simple-test' },
      { path: 'react/simple-test.mdx', url: '/docs/react/simple-test' },
      { path: 'astro/simple-test.mdx', url: '/docs/astro/simple-test' },
    ])

    const distFiles = await treeDir(pathJoin('./dist'))

    expect(distFiles.length).toBe(7)
    expect(distFiles).toContain('manifest.json')
    expect(distFiles).toContain('directory.json')
    expect(distFiles).toContain('links.json')
    expect(distFiles).toContain('simple-test.mdx')
    expect(distFiles).toContain('react/simple-test.mdx')
    expect(distFiles).toContain('vue/simple-test.mdx')
    expect(distFiles).toContain('astro/simple-test.mdx')
  })

  test('<If> content filtered out when sdk is in frontmatter', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Simple Test', href: '/docs/simple-test' }],
        }),
      },
      {
        path: './docs/simple-test.mdx',
        content: `---
title: Simple Test
sdk: react, expo
---

# Simple Test Page

<If sdk="react">
  React Content
</If>

Testing with a simple page.`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react', 'expo'],
      }),
    )

    expect(await readFile(pathJoin('./dist/react/simple-test.mdx'))).toContain('React Content')

    expect(await readFile(pathJoin('./dist/expo/simple-test.mdx'))).not.toContain('React Content')
  })

  test('Invalid SDK in frontmatter fails the build', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Simple Test', href: '/docs/simple-test' }],
        }),
      },
      {
        path: './docs/simple-test.mdx',
        content: `---
title: Simple Test
sdk: react, expo, coffeescript
---

# Simple Test Page

Testing with a simple page.`,
      },
    ])

    const promise = build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react', 'expo'],
      }),
    )

    await expect(promise).rejects.toThrow(`Invalid SDK ["coffeescript"], the valid SDKs are ["react","expo"]`)
  })

  test('Invalid SDK in <If> fails the build', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Simple Test', href: '/docs/simple-test' }],
        }),
      },
      {
        path: './docs/simple-test.mdx',
        content: `---
title: Simple Test
sdk: react, expo
---

# Simple Test Page

<If sdk="astro">
  astro Content
</If>

Testing with a simple page.`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react', 'expo'],
      }),
    )

    expect(output).toContain(`warning sdk \"astro\" in <If /> is not a valid SDK`)
  })

  test('<If> SDK not in frontmatter fails the build', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Simple Test', href: '/docs/simple-test' }],
        }),
      },
      {
        path: './docs/simple-test.mdx',
        content: `---
title: Simple Test
sdk: react, expo
---

# Simple Test Page

<If sdk="nextjs">
  Next.js Content
</If>

Testing with a simple page.`,
      },
    ])

    const promise = build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react', 'expo', 'nextjs'],
      }),
    )

    await expect(promise).rejects.toThrow(
      `<If /> component is attempting to filter to sdk "nextjs" but it is not available in the docs frontmatter ["react", "expo"]`,
    )
  })

  test('<If> SDK not in manifest fails the build', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({ navigationType: 'flat', navigation: [] }),
      },
      {
        path: './docs/manifest.react.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Simple Test', href: '/docs/simple-test' }],
        }),
      },
      {
        path: './docs/simple-test.mdx',
        content: `---
title: Simple Test
description: A simple test page
---

# Simple Test Page

<If sdk="expo">
  Expo Content
</If>

Testing with a simple page.`,
      },
    ])

    const promise = build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react', 'expo'],
      }),
    )

    await expect(promise).rejects.toThrow('no navigation occurrence of /docs/simple-test makes it available')
  })

  test('<If> SDK is available when the doc is listed unscoped in the main manifest and scoped in an SDK manifest', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'sectioned',
          navigation: [{ title: 'Guides', topNav: true, items: [{ title: 'CLI', href: '/docs/cli' }] }],
        }),
      },
      {
        path: './docs/manifest.ios.json',
        content: JSON.stringify({ navigationType: 'flat', navigation: [{ title: 'CLI', href: '/docs/cli' }] }),
      },
      {
        path: './docs/cli.mdx',
        content: `---
title: CLI
description: The CLI
---

# CLI

<If sdk="nextjs">
  Next.js only
</If>`,
      },
    ])

    await expect(
      build(await createConfig({ ...baseConfig, basePath: tempDir, validSdks: ['nextjs', 'ios'] })),
    ).resolves.toBeDefined()
  })

  test('should generate appropriate landing pages for SDK-specific docs', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'SDK Document', href: '/docs/sdk-document' }],
        }),
      },
      {
        path: './docs/sdk-document.mdx',
        content: `---
title: SDK Document
description: This document is available for React and Next.js.
sdk: react, nextjs
---

# SDK Document

This document is available for React and Next.js.`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react', 'nextjs'],
      }),
    )

    // Check that SDK-specific versions were created
    expect(await fileExists(pathJoin('./dist/react/sdk-document.mdx'))).toBe(true)
    expect(await fileExists(pathJoin('./dist/nextjs/sdk-document.mdx'))).toBe(true)

    // Check that a landing page was created at the original URL
    expect(await fileExists(pathJoin('./dist/sdk-document.mdx'))).toBe(true)

    // Verify landing page content
    expect(await readFile(pathJoin('./dist/sdk-document.mdx'))).toBe(
      `---
metadata:
  title: SDK Document
description: This document is available for React and Next.js.
template: wide
redirectPage: "true"
availableSdks: react,nextjs
notAvailableSdks: ""
search:
  exclude: true
canonical: /docs/:sdk:/sdk-document
---
<SDKDocRedirectPage title="SDK Document" description="This document is available for React and Next.js." href="/docs/:sdk:/sdk-document" sdks={["react","nextjs"]} />`,
    )
  })

  test('should handle SDK filtering with deeply nested manifest structures', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'sectioned',
          navigation: [
            {
              title: 'Section',
              topNav: true,
              items: [
                {
                  title: 'Top Level',
                  items: [
                    {
                      title: 'Mid Level',
                      items: [
                        {
                          title: 'Deep Level',
                          items: [{ title: 'Deeply Nested Page', href: '/docs/deeply-nested-nextjs' }],
                        },
                        {
                          title: 'Deep Level',
                          items: [{ title: 'Deeply Nested Page', href: '/docs/deeply-nested-react' }],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        }),
      },
      {
        path: './docs/deeply-nested-nextjs.mdx',
        content: `---
title: Deeply Nested Page
sdk: nextjs
---

Content for Next.js users.`,
      },
      {
        path: './docs/deeply-nested-react.mdx',
        content: `---
title: Deeply Nested Page
sdk: react
---

Content for React users.`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react', 'nextjs', 'js-frontend'],
      }),
    )

    expect(JSON.parse(await readFile(pathJoin('./dist/manifest.json')))).toEqual({
      flags: {},
      navigation: {
        default: {
          type: 'sectioned',
          sections: [
            {
              title: 'Section',
              sdk: ['nextjs', 'react'],
              items: [
                {
                  title: 'Top Level',
                  sdk: ['nextjs', 'react'],
                  items: [
                    {
                      title: 'Mid Level',
                      sdk: ['nextjs', 'react'],
                      items: [
                        {
                          title: 'Deep Level',
                          sdk: ['nextjs'],
                          items: [
                            {
                              href: '/docs/deeply-nested-nextjs',
                              sdk: ['nextjs'],
                              title: 'Deeply Nested Page',
                            },
                          ],
                        },
                        {
                          title: 'Deep Level',
                          sdk: ['react'],
                          items: [
                            {
                              title: 'Deeply Nested Page',
                              sdk: ['react'],
                              href: '/docs/deeply-nested-react',
                            },
                          ],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      },
    })

    // Page should be available in nextjs (from manifest deep nesting)
    expect(await fileExists(pathJoin('./dist/deeply-nested-nextjs.mdx'))).toBe(true)
    expect(await readFile(pathJoin('./dist/deeply-nested-nextjs.mdx'))).toContain('Content for Next.js users.')
    expect(await readFile(pathJoin('./dist/deeply-nested-nextjs.mdx'))).not.toContain('Content for React users.')

    // Page should be available in react (from parent manifest item)
    expect(await fileExists(pathJoin('./dist/deeply-nested-react.mdx'))).toBe(true)
    expect(await readFile(pathJoin('./dist/deeply-nested-react.mdx'))).toContain('Content for React users.')
    expect(await readFile(pathJoin('./dist/deeply-nested-react.mdx'))).not.toContain('Content for Next.js users.')

    // Page should NOT be available in js-frontend (filtered out by manifest)
    expect(await fileExists(pathJoin('./dist/js-frontend/deeply-nested-nextjs.mdx'))).toBe(false)
    expect(await fileExists(pathJoin('./dist/js-frontend/deeply-nested-react.mdx'))).toBe(false)
  })

  test('should correctly process multiple <If /> blocks with different SDKs in a single document', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            {
              title: 'Multiple SDK Blocks',
              href: '/multiple-sdk-blocks',
            },
          ],
        }),
      },
      {
        path: './docs/multiple-sdk-blocks.mdx',
        content: `---
title: Multiple SDK Blocks
sdk: react, nextjs, js-frontend
---

# Multiple SDK Blocks

<If sdk="react">
  This content is for React users only.
</If>

<If sdk="nextjs">
  This content is for Next.js users only.
</If>

<If sdk="js-frontend">
  This content is for JavaScript Frontend users only.
</If>

Common content for all SDKs.`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react', 'nextjs', 'js-frontend'],
      }),
    )

    // Check React version
    expect(await fileExists(pathJoin('./dist/react/multiple-sdk-blocks.mdx'))).toBe(true)
    const reactContent = await readFile(pathJoin('./dist/react/multiple-sdk-blocks.mdx'))
    expect(reactContent).toContain('This content is for React users only.')
    expect(reactContent).not.toContain('This content is for Next.js users only.')
    expect(reactContent).not.toContain('This content is for JavaScript Frontend users only.')
    expect(reactContent).toContain('Common content for all SDKs.')

    // Check Next.js version
    expect(await fileExists(pathJoin('./dist/nextjs/multiple-sdk-blocks.mdx'))).toBe(true)
    const nextjsContent = await readFile(pathJoin('./dist/nextjs/multiple-sdk-blocks.mdx'))
    expect(nextjsContent).not.toContain('This content is for React users only.')
    expect(nextjsContent).toContain('This content is for Next.js users only.')
    expect(nextjsContent).not.toContain('This content is for JavaScript Frontend users only.')
    expect(nextjsContent).toContain('Common content for all SDKs.')

    // Check JavaScript Frontend version
    expect(await fileExists(pathJoin('./dist/js-frontend/multiple-sdk-blocks.mdx'))).toBe(true)
    const jsContent = await readFile(pathJoin('./dist/js-frontend/multiple-sdk-blocks.mdx'))
    expect(jsContent).not.toContain('This content is for React users only.')
    expect(jsContent).not.toContain('This content is for Next.js users only.')
    expect(jsContent).toContain('This content is for JavaScript Frontend users only.')
    expect(jsContent).toContain('Common content for all SDKs.')
  })

  test('should handle nested <If /> components correctly', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            {
              title: 'Parent Group',
              items: [{ title: 'Nested SDK Page', href: '/docs/nested-sdk-page' }],
            },
          ],
        }),
      },
      {
        path: './docs/nested-sdk-page.mdx',
        content: `---
title: Nested SDK Page
sdk: react, nextjs
---

# Nested SDK Filtering

<If sdk={["nextjs", "react"]}>
  This content is for React users.

  <If sdk="nextjs">
    This is nested content specifically for Next.js users who are also using React.
  </If>
</If>

Common content for all SDKs.`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react', 'nextjs'],
      }),
    )

    // Check React output has only React content
    const reactOutput = await readFile(pathJoin('./dist/react/nested-sdk-page.mdx'))
    expect(reactOutput).toContain('This content is for React users.')
    expect(reactOutput).not.toContain('This is nested content specifically for Next.js users')

    // Check Next.js output has both React and Next.js content
    const nextjsOutput = await readFile(pathJoin('./dist/nextjs/nested-sdk-page.mdx'))
    expect(nextjsOutput).toContain('This content is for React users.')
    expect(nextjsOutput).toContain('This is nested content specifically for Next.js users')
  })

  test('should support <If /> components with array syntax for multiple SDKs', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            {
              title: 'Multiple SDK Test',
              href: '/docs/multiple-sdk-test',
            },
          ],
        }),
      },
      {
        path: './docs/multiple-sdk-test.mdx',
        content: `---
title: Multiple SDK Test
sdk: react, nextjs, js-frontend
---

# Multiple SDK Test

<If sdk={["react", "nextjs"]}>
  This content is for React and Next.js users.
</If>

<If sdk={["js-frontend"]}>
  This content is for JavaScript Frontend users.
</If>

Common content for all SDKs.`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react', 'nextjs', 'js-frontend'],
      }),
    )

    // Check React output has React content but not JavaScript Frontend content
    const reactOutput = await readFile(pathJoin('./dist/react/multiple-sdk-test.mdx'))
    expect(reactOutput).toContain('This content is for React and Next.js users.')
    expect(reactOutput).not.toContain('This content is for JavaScript Frontend users.')

    // Check Next.js output has Next.js content but not JavaScript Frontend content
    const nextjsOutput = await readFile(pathJoin('./dist/nextjs/multiple-sdk-test.mdx'))
    expect(nextjsOutput).toContain('This content is for React and Next.js users.')
    expect(nextjsOutput).not.toContain('This content is for JavaScript Frontend users.')

    // Check JavaScript Frontend output has JavaScript Frontend content but not React/Next.js content
    const jsOutput = await readFile(pathJoin('./dist/js-frontend/multiple-sdk-test.mdx'))
    expect(jsOutput).toContain('This content is for JavaScript Frontend users.')
    expect(jsOutput).not.toContain('This content is for React and Next.js users.')
  })

  test('should handle <If /> components with `notSdk` prop', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            {
              title: 'Overview',
              href: '/docs/overview',
            },
          ],
        }),
      },
      {
        path: './docs/overview.mdx',
        content: `---
title: Overview
sdk: nextjs, react
---

# Hello World

<If notSdk="nextjs">
  This content is for React users only.
</If>

<If notSdk="react">
  This content is for Next.js users only.
</If>`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['nextjs', 'react'],
      }),
    )

    expect(await readFile(pathJoin('./dist/nextjs/overview.mdx'))).toContain('This content is for Next.js users only.')
    expect(await readFile(pathJoin('./dist/react/overview.mdx'))).toContain('This content is for React users only.')
  })

  test('should handle <If /> components with both `sdk` and `notSdk` props', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            {
              title: 'Overview',
              href: '/docs/overview',
            },
          ],
        }),
      },
      {
        path: './docs/overview.mdx',
        content: `---
title: Overview
sdk: nextjs, react
---

# Hello World

<If notSdk="nextjs" sdk="react">
  This content is for React users only.
</If>
`,
      },
    ])

    const promise = build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['nextjs', 'react'],
      }),
    )

    await expect(promise).rejects.toThrow(
      'Cannot pass both "sdk" and "notSdk" props to <If /> component, you must choose one or the other.',
    )
  })

  test('should not fail when <If notSdk /> excludes SDKs not in page scope', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            {
              title: 'Overview',
              href: '/docs/overview',
            },
          ],
        }),
      },
      {
        path: './docs/overview.mdx',
        content: `---
title: Overview
sdk: nextjs, react
---

# Hello World

<If notSdk={["ios", "android"]}>
  This content is for non-mobile users.
</If>`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['nextjs', 'react', 'ios', 'android'],
      }),
    )

    expect(await readFile(pathJoin('./dist/nextjs/overview.mdx'))).toContain('This content is for non-mobile users.')
    expect(await readFile(pathJoin('./dist/react/overview.mdx'))).toContain('This content is for non-mobile users.')
  })

  test('should not warn when a partial with out-of-scope <If> SDKs is embedded in a page', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            {
              title: 'Overview',
              href: '/docs/overview',
            },
          ],
        }),
      },
      {
        path: './docs/_partials/multi-sdk-example.mdx',
        content: `<If sdk="expo">
  Expo content
</If>

<If sdk="nextjs">
  Next.js content
</If>`,
      },
      {
        path: './docs/overview.mdx',
        content: `---
title: Overview
sdk: nextjs, react
---

# Hello World

<Include src="_partials/multi-sdk-example" />`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['nextjs', 'react', 'expo'],
      }),
    )

    const nextjsOutput = await readFile(pathJoin('./dist/nextjs/overview.mdx'))
    expect(nextjsOutput).toContain('Next.js content')
    expect(nextjsOutput).not.toContain('Expo content')
  })

  test('should not fail when <If /> uses ignoreSdkWarning with out-of-scope SDK', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            {
              title: 'Overview',
              href: '/docs/overview',
            },
          ],
        }),
      },
      {
        path: './docs/overview.mdx',
        content: `---
title: Overview
sdk: nextjs, react
---

# Hello World

<If sdk="expo" ignoreSdkWarning>
  This content is for Expo users.
</If>`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['nextjs', 'react', 'expo'],
      }),
    )

    // Build should succeed without the validator failing on out-of-scope "expo"
    expect(await readFile(pathJoin('./dist/nextjs/overview.mdx'))).not.toContain('This content is for Expo users.')
    expect(await readFile(pathJoin('./dist/react/overview.mdx'))).not.toContain('This content is for Expo users.')
  })

  test('should embed canonical link in frontmatter', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            {
              title: 'Overview',
              href: '/docs/overview',
            },
          ],
        }),
      },
      {
        path: './docs/overview.mdx',
        content: `---
title: Overview
sdk: fastify, expressjs
---

# Hello World`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['fastify', 'expressjs'],
      }),
    )

    expect(await readFile(pathJoin('./dist/fastify/overview.mdx'))).toContain('canonical: /docs/:sdk:/overview')
    expect(await readFile(pathJoin('./dist/expressjs/overview.mdx'))).toContain('canonical: /docs/:sdk:/overview')
  })

  test('should process documents with SDK already in path without redirect page', async () => {
    const { tempDir, readFile, listFiles } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'sectioned',
          navigation: [
            { title: 'Section', topNav: true, items: [{ title: 'React Guide', href: '/docs/references/react/guide' }] },
          ],
        }),
      },
      {
        path: './docs/references/react/guide.mdx',
        content: `---
title: React Guide
description: React Guide
sdk: react
---

# React Guide
`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    expect(await readFile('./dist/references/react/guide.mdx')).toBe(`---
title: React Guide
description: React Guide
sdk: react
sdkScoped: "true"
canonical: /docs/references/react/guide
availableSdks: react
notAvailableSdks: ""
activeSdk: react
sourceFile: /docs/references/react/guide.mdx
---

# React Guide
`)

    expect(await listFiles('dist/')).toEqual([
      'directory.json',
      'links.json',
      'manifest.json',
      'references/react/guide.mdx',
    ])

    expect(JSON.parse(await readFile('./dist/manifest.json'))).toEqual({
      flags: {},
      navigation: {
        default: {
          type: 'sectioned',
          sections: [
            {
              title: 'Section',
              items: [
                {
                  href: '/docs/references/react/guide',
                  sdk: ['react'],
                  title: 'React Guide',
                },
              ],
            },
          ],
        },
      },
    })

    expect(JSON.parse(await readFile('./dist/directory.json'))).toEqual([
      {
        path: 'references/react/guide.mdx',
        url: '/docs/references/react/guide',
      },
    ])
  })

  test('should process single SDK documents without redirect page', async () => {
    const { tempDir, readFile, listFiles } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'sectioned',
          navigation: [{ title: 'Section', topNav: true, items: [{ title: 'React Guide', href: '/docs/guide' }] }],
        }),
      },
      {
        path: './docs/guide.mdx',
        content: `---
title: React Guide
description: React Guide
sdk: react
---

# React Guide
`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    expect(await readFile('./dist/guide.mdx')).toBe(`---
title: React Guide
description: React Guide
sdk: react
sdkScoped: "true"
canonical: /docs/guide
availableSdks: react
notAvailableSdks: ""
activeSdk: react
sourceFile: /docs/guide.mdx
---

# React Guide
`)

    expect(await listFiles('dist/')).toEqual(['directory.json', 'guide.mdx', 'links.json', 'manifest.json'])

    expect(JSON.parse(await readFile('./dist/manifest.json'))).toEqual({
      flags: {},
      navigation: {
        default: {
          type: 'sectioned',
          sections: [
            {
              title: 'Section',
              items: [
                {
                  href: '/docs/guide',
                  sdk: ['react'],
                  title: 'React Guide',
                },
              ],
            },
          ],
        },
      },
    })

    expect(JSON.parse(await readFile('./dist/directory.json'))).toEqual([
      {
        path: 'guide.mdx',
        url: '/docs/guide',
      },
    ])
  })

  test('should add sdkScoped false and canonical URL to non-SDK-scoped documents', async () => {
    const { tempDir, readFile } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'API Doc', href: '/docs/api-doc' }],
        }),
      },
      {
        path: './docs/api-doc.mdx',
        content: `---
title: API Documentation
description: x
---

# API Documentation
`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    expect(await readFile('./dist/api-doc.mdx')).toBe(`---
title: API Documentation
description: x
sdkScoped: "false"
canonical: /docs/api-doc
sourceFile: /docs/api-doc.mdx
---

# API Documentation
`)
  })

  test('should remove /index from canonical URLs for index.mdx files', async () => {
    const { tempDir, readFile } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Home', href: '/docs/index' },
            { title: 'Guides', href: '/docs/guides/index' },
            { title: 'SDK Overview', href: '/docs/sdk/index' },
          ],
        }),
      },
      {
        path: './docs/index.mdx',
        content: `---
title: Home
description: Welcome to the docs
---

# Welcome
`,
      },
      {
        path: './docs/guides/index.mdx',
        content: `---
title: Guides
description: Guides overview
---

# Guides Overview
`,
      },
      {
        path: './docs/sdk/index.mdx',
        content: `---
title: SDK Overview
description: SDK documentation
sdk: react, nextjs
---

# SDK Overview
`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react', 'nextjs'],
      }),
    )

    // Test root index.mdx - canonical should be /docs not /docs/index
    expect(await readFile('./dist/index.mdx')).toContain('canonical: /docs\n')

    // Test nested index.mdx - canonical should be /docs/guides not /docs/guides/index
    expect(await readFile('./dist/guides/index.mdx')).toContain('canonical: /docs/guides\n')

    // Test SDK-scoped nested index.mdx - canonical should be /docs/:sdk:/sdk not /docs/:sdk:/sdk/index
    expect(await readFile('./dist/react/sdk/index.mdx')).toContain('canonical: /docs/:sdk:/sdk\n')
    expect(await readFile('./dist/nextjs/sdk/index.mdx')).toContain('canonical: /docs/:sdk:/sdk\n')

    // directory.json should mirror the canonical URLs (root index has no trailing slash).
    const directory = JSON.parse(await readFile('./dist/directory.json')) as Array<{
      path: string
      url: string
    }>
    const urlByPath = Object.fromEntries(directory.map((entry) => [entry.path, entry.url]))
    expect(urlByPath['index.mdx']).toBe('/docs')
    expect(urlByPath['guides/index.mdx']).toBe('/docs/guides')
    expect(urlByPath['react/sdk/index.mdx']).toBe('/docs/react/sdk')
    expect(urlByPath['nextjs/sdk/index.mdx']).toBe('/docs/nextjs/sdk')
  })

  test('directory.json excludes partials and tooltips', async () => {
    const { tempDir, readFile } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Intro', href: '/docs/intro' },
            { title: 'Billing Overview', href: '/docs/billing/overview' },
          ],
        }),
      },
      {
        path: './docs/_partials/global-partial.mdx',
        content: `Shared global partial content.`,
      },
      {
        path: './docs/billing/_partials/local-partial.mdx',
        content: `Local billing partial content.`,
      },
      {
        path: './docs/_tooltips/sample-tooltip.mdx',
        content: `Sample tooltip content.`,
      },
      {
        path: './docs/intro.mdx',
        content: `---
title: Intro
description: Intro page
---

<Include src="_partials/global-partial" />

[Tooltip](!sample-tooltip)
`,
      },
      {
        path: './docs/billing/overview.mdx',
        content: `---
title: Billing Overview
description: Billing overview page
---

<Include src="_partials/local-partial" />
`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
        tooltips: {
          inputPath: '../docs/_tooltips',
          outputPath: './_tooltips',
        },
      }),
    )

    const directory = JSON.parse(await readFile('./dist/directory.json')) as Array<{
      path: string
      url: string
    }>

    expect(directory).toEqual([
      { path: 'intro.mdx', url: '/docs/intro' },
      { path: 'billing/overview.mdx', url: '/docs/billing/overview' },
    ])

    expect(directory.some((entry) => entry.path.includes('_partials'))).toBe(false)
    expect(directory.some((entry) => entry.path.includes('_tooltips'))).toBe(false)
  })

  test('should not inject :sdk: for single SDK documents when multiple SDKs are available', async () => {
    const { tempDir, readFile, listFiles } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'sectioned',
          navigation: [
            {
              title: 'Section',
              topNav: true,
              items: [
                {
                  title: 'Next.js Quickstart (Pages Router)',
                  href: '/docs/quickstarts/nextjs-pages-router',
                },
              ],
            },
          ],
        }),
      },
      {
        path: './docs/quickstarts/nextjs-pages-router.mdx',
        content: `---
title: Next.js Quickstart (Pages Router)
description: Add authentication and user management to your Next.js app with Clerk.
sdk: nextjs
---

# Next.js Quickstart (Pages Router)
`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react', 'nextjs'], // Multiple SDKs available, but document only supports nextjs
      }),
    )

    // Should NOT inject :sdk: in manifest because document only supports one SDK
    expect(JSON.parse(await readFile('./dist/manifest.json'))).toEqual({
      flags: {},
      navigation: {
        default: {
          type: 'sectioned',
          sections: [
            {
              title: 'Section',
              sdk: ['nextjs'],
              items: [
                {
                  href: '/docs/quickstarts/nextjs-pages-router', // Should NOT have :sdk:
                  sdk: ['nextjs'],
                  title: 'Next.js Quickstart (Pages Router)',
                },
              ],
            },
          ],
        },
      },
    })

    // Should process document without redirect page
    expect(await listFiles('dist/')).toEqual([
      'directory.json',
      'links.json',
      'manifest.json',
      'quickstarts/nextjs-pages-router.mdx',
    ])

    expect(await readFile('./dist/quickstarts/nextjs-pages-router.mdx')).toBe(`---
title: Next.js Quickstart (Pages Router)
description: Add authentication and user management to your Next.js app with Clerk.
sdk: nextjs
sdkScoped: "true"
canonical: /docs/quickstarts/nextjs-pages-router
availableSdks: nextjs
notAvailableSdks: react
activeSdk: nextjs
sourceFile: /docs/quickstarts/nextjs-pages-router.mdx
---

# Next.js Quickstart (Pages Router)
`)
  })

  test('an SDK variant file with no base doc fails the build', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({ navigationType: 'flat', navigation: [{ title: 'Page', href: '/docs/page' }] }),
      },
      {
        path: './docs/page.react.mdx',
        content: `---\ntitle: Page React\ndescription: A page\nsdk: react\n---\n\n# Page`,
      },
    ])

    await expect(
      build(await createConfig({ ...baseConfig, basePath: tempDir, validSdks: ['nextjs', 'react'] })),
    ).rejects.toThrow('page.react.mdx is an SDK variant file but no base doc exists at /docs/page')
  })

  test('an SDK variant file beside a base doc with no frontmatter sdk fails the build', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({ navigationType: 'flat', navigation: [{ title: 'Page', href: '/docs/page' }] }),
      },
      { path: './docs/page.mdx', content: `---\ntitle: Page\ndescription: A page\n---\n\n# Page` },
      {
        path: './docs/page.react.mdx',
        content: `---\ntitle: Page React\ndescription: A page\nsdk: react\n---\n\n# Page`,
      },
    ])

    await expect(
      build(await createConfig({ ...baseConfig, basePath: tempDir, validSdks: ['nextjs', 'react'] })),
    ).rejects.toThrow('/docs/page has SDK variant file(s) for react but its base file declares no frontmatter sdk')
  })

  test('navTitle on a doc with no SDK variants fails the build', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({ navigationType: 'flat', navigation: [{ title: 'Page', href: '/docs/page' }] }),
      },
      {
        path: './docs/page.mdx',
        content: `---
title: Page
description: A page
navTitle: Short page
---

# Page`,
      },
    ])

    await expect(
      build(await createConfig({ ...baseConfig, basePath: tempDir, validSdks: ['nextjs', 'react'] })),
    ).rejects.toThrow('navTitle is set on /docs/page but the doc has no SDK variants')
  })

  test.each([
    ['an empty string', 'navTitle: ""'],
    ['whitespace', "navTitle: '   '"],
    ['a list', 'navTitle:\n  - a'],
    ['a number', 'navTitle: 3'],
  ])('navTitle that is %s fails the build', async (_label, line) => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({ navigationType: 'flat', navigation: [{ title: 'Q', href: '/docs/q' }] }),
      },
      { path: './docs/q.mdx', content: `---\ntitle: Q\ndescription: Q\nsdk: nextjs\n${line}\n---\n\n# Q` },
      { path: './docs/q.react.mdx', content: `---\ntitle: Q React\ndescription: Q\nsdk: react\n---\n\n# Q` },
    ])

    await expect(
      build(await createConfig({ ...baseConfig, basePath: tempDir, validSdks: ['nextjs', 'react'] })),
    ).rejects.toThrow('navTitle must be a non-empty string')
  })

  test('navTitle is accepted on a base doc with variants and on a variant file, and never reaches generated MDX', async () => {
    const { tempDir, readFile } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Quickstart', href: '/docs/quickstart' }],
        }),
      },
      {
        path: './docs/quickstart.mdx',
        content: `---
title: Next.js Quickstart (App Router)
description: Next.js
sdk: nextjs
navTitle: Quickstart (App Router)
---

# Next.js`,
      },
      {
        path: './docs/quickstart.react.mdx',
        content: `---
title: React Quickstart
description: React
sdk: react
navTitle: Quickstart (Vite)
---

# React`,
      },
    ])

    await build(await createConfig({ ...baseConfig, basePath: tempDir, validSdks: ['nextjs', 'react'] }))

    // The helper's readFile already resolves against the temp dir; do not combine it with pathJoin.
    for (const file of ['./dist/nextjs/quickstart.mdx', './dist/react/quickstart.mdx', './dist/quickstart.mdx']) {
      expect(await readFile(file)).not.toContain('navTitle')
    }
  })

  test('navTitle is checked for Clerk feature proper nouns', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({ navigationType: 'flat', navigation: [{ title: 'Q', href: '/docs/q' }] }),
      },
      {
        path: './docs/q.mdx',
        content: `---\ntitle: Q\ndescription: Q\nsdk: nextjs\nnavTitle: organization domains\n---\n\n# Q`,
      },
      { path: './docs/q.react.mdx', content: `---\ntitle: Q React\ndescription: Q\nsdk: react\n---\n\n# Q` },
    ])

    const output = await build(await createConfig({ ...baseConfig, basePath: tempDir, validSdks: ['nextjs', 'react'] }))

    expect(output).toContain('the frontmatter navTitle')
  })

  test('navTitle expands one manifest item into one dist item per sidenav label', async () => {
    const { tempDir, readFile } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'sectioned',
          navigation: [
            {
              title: 'Section',
              topNav: true,
              items: [{ title: 'Getting started', items: [{ title: 'Quickstart', href: '/docs/quickstart' }] }],
            },
          ],
        }),
      },
      {
        path: './docs/quickstart.mdx',
        content: `---\ntitle: Next.js Quickstart (App Router)\ndescription: Next.js\nsdk: nextjs\nnavTitle: Quickstart (App Router)\n---\n\nNext.js`,
      },
      {
        path: './docs/quickstart.react.mdx',
        content: `---\ntitle: React Quickstart\ndescription: React\nsdk: react\nnavTitle: Quickstart (Vite)\n---\n\nReact`,
      },
      {
        path: './docs/quickstart.ios.mdx',
        content: `---\ntitle: iOS Quickstart\ndescription: iOS\nsdk: ios\n---\n\niOS`,
      },
    ])

    await build(await createConfig({ ...baseConfig, basePath: tempDir, validSdks: ['nextjs', 'react', 'ios'] }))

    expect(JSON.parse(await readFile('./dist/manifest.json'))).toEqual({
      flags: {},
      navigation: {
        default: {
          type: 'sectioned',
          sections: [
            {
              title: 'Section',
              items: [
                {
                  title: 'Getting started',
                  items: [
                    { title: 'Quickstart', href: '/docs/:sdk:/quickstart', sdk: ['ios'] },
                    { title: 'Quickstart (App Router)', href: '/docs/:sdk:/quickstart', sdk: ['nextjs'] },
                    { title: 'Quickstart (Vite)', href: '/docs/:sdk:/quickstart', sdk: ['react'] },
                  ],
                },
              ],
            },
          ],
        },
      },
    })
  })

  test('a navTitle shared by every SDK replaces the manifest title', async () => {
    const { tempDir, readFile } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Quickstart', href: '/docs/quickstart' }],
        }),
      },
      {
        path: './docs/quickstart.mdx',
        content: `---\ntitle: Q\ndescription: Q\nsdk: nextjs\nnavTitle: Start here\n---\n\nQ`,
      },
      {
        path: './docs/quickstart.react.mdx',
        content: `---\ntitle: Q React\ndescription: Q\nsdk: react\nnavTitle: Start here\n---\n\nQ`,
      },
    ])

    await build(await createConfig({ ...baseConfig, basePath: tempDir, validSdks: ['nextjs', 'react'] }))

    expect(JSON.parse(await readFile('./dist/manifest.json')).navigation.default.items).toEqual([
      { title: 'Start here', href: '/docs/:sdk:/quickstart', sdk: ['nextjs', 'react'] },
    ])
  })
})

describe('Heading Validation', () => {
  test('should error on duplicate headings', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Duplicate Headings', href: '/docs/duplicate-headings' }],
        }),
      },
      {
        path: './docs/duplicate-headings.mdx',
        content: `---
title: Duplicate Headings
description: Duplicate Headings page
---

# Heading {{ id: 'custom-id' }}

## Another Heading {{ id: 'custom-id' }}

[Link to first heading](#custom-id)`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    expect(output).toContain(
      'Doc "/docs/duplicate-headings" contains a duplicate heading id "custom-id", please ensure all heading ids are unique',
    )
  })

  test('should error on h1 headings in content', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Quickstart', href: '/docs/quickstart' }],
        }),
      },
      {
        path: './docs/quickstart.mdx',
        content: `---
title: Quickstart
description: Quickstart page
---

# Quickstart

## Section`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    expect(output).toContain(
      'Doc "/docs/quickstart" contains an h1 heading (# ...) in its content. The page title comes from the frontmatter "title", so use an h2 (##) or lower',
    )
  })

  test('should error on h1 headings pulled in from a partial', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Quickstart', href: '/docs/quickstart' }],
        }),
      },
      {
        path: './docs/_partials/intro.mdx',
        content: `# Partial Title`,
      },
      {
        path: './docs/quickstart.mdx',
        content: `---
title: Quickstart
description: Quickstart page
---

<Include src="_partials/intro" />

## Section`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    expect(output).toContain('contains an h1 heading (# ...) in its content')
  })

  test('should not error on h2 and lower headings', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Quickstart', href: '/docs/quickstart' }],
        }),
      },
      {
        path: './docs/quickstart.mdx',
        content: `---
title: Quickstart
description: Quickstart page
---

## Section

### Subsection`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    expect(output).toBe('')
  })

  test('should not error on duplicate headings if they are in different <If /> components', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Quickstart', href: '/docs/quickstart' }],
        }),
      },
      {
        path: './docs/quickstart.mdx',
        content: `---
title: Quickstart
description: Quickstart page
sdk: react, nextjs
---

<If sdk="react">
  ## Title {{ id: 'title' }}
</If>

<If sdk="nextjs">
  ## Title {{ id: 'title' }}
</If>`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react', 'nextjs'],
      }),
    )

    expect(output).toBe('')
  })

  test('should error on duplicate headings if they are in different <If /> components but with the same sdk', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Quickstart', href: '/docs/quickstart' }],
        }),
      },
      {
        path: './docs/quickstart.mdx',
        content: `---
title: Quickstart
description: Quickstart page
sdk: react, nextjs
---

<If sdk="react">
  # Title {{ id: 'title' }}
</If>

<If sdk="react">
  # Title {{ id: 'title' }}
</If>`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react', 'nextjs'],
      }),
    )

    expect(output).toContain(
      'Doc "/docs/quickstart.mdx" contains a duplicate heading id "title", please ensure all heading ids are unique',
    )
  })

  test('should error on duplicate headings if they are in different <If /> components but with the same sdk without sdk in frontmatter', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Quickstart', href: '/docs/quickstart' }],
        }),
      },
      {
        path: './docs/quickstart.mdx',
        content: `---
title: Quickstart
description: Quickstart page
---

<If sdk="react">
  # Title {{ id: 'title' }}
</If>

<If sdk="react">
  # Title {{ id: 'title' }}
</If>`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    expect(output).toContain(
      'Doc "/docs/quickstart.mdx" contains a duplicate heading id "title", please ensure all heading ids are unique',
    )
  })

  test('should error on duplicate heading contributed by an embedded partial in a core doc with <If /> components', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Quickstart', href: '/docs/quickstart' }],
        }),
      },
      {
        path: './docs/_partials/dup-heading.mdx',
        content: `## Partial Heading {{ id: 'shared-id' }}`,
      },
      {
        // Core doc (no `sdk` frontmatter) that contains an <If /> component, so
        // heading validation only happens in the dedicated <If /> pass. The
        // authored heading collides with a heading embedded from a partial.
        path: './docs/quickstart.mdx',
        content: `---
title: Quickstart
description: Quickstart page
---

# Authored Heading {{ id: 'shared-id' }}

<Include src="_partials/dup-heading" />

<If sdk="react">
  Conditional content
</If>`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react', 'nextjs'],
      }),
    )

    expect(output).toContain(
      'Doc "/docs/quickstart.mdx" contains a duplicate heading id "shared-id", please ensure all heading ids are unique',
    )
  })

  test('Should support id in a call out block', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Quickstart', href: '/docs/quickstart' }],
        }),
      },
      {
        path: './docs/quickstart.mdx',
        content: `---
title: Quickstart
description: Quickstart page
---

> [!NOTE my-callout]
> This is a call out

[Link to call out](#my-callout)
`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    expect(output).toBe('')
  })
})

describe('Includes and Partials', () => {
  test('<Include /> Component embeds content in to guide', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Simple Test', href: '/docs/simple-test' }],
        }),
      },
      {
        path: './docs/_partials/test-partial.mdx',
        content: `Test Partial Content`,
      },
      {
        path: './docs/simple-test.mdx',
        content: `---
title: Simple Test
---

<Include src="_partials/test-partial" />

# Simple Test Page`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    expect(await readFile(pathJoin('./dist/simple-test.mdx'))).toContain('Test Partial Content')
  })

  test('<Include /> Component embeds content in to sdk scoped guide', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Simple Test', href: '/docs/simple-test' }],
        }),
      },
      {
        path: './docs/_partials/test-partial.mdx',
        content: `Test Partial Content`,
      },
      {
        path: './docs/simple-test.mdx',
        content: `---
title: Simple Test
sdk: react, nextjs
---

<Include src="_partials/test-partial" />

# Simple Test Page`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react', 'nextjs'],
      }),
    )

    expect(await readFile(pathJoin('./dist/react/simple-test.mdx'))).toContain('Test Partial Content')
    expect(await readFile(pathJoin('./dist/react/simple-test.mdx'))).not.toContain(
      '<Include src="_partials/test-partial" />',
    )
    expect(await readFile(pathJoin('./dist/nextjs/simple-test.mdx'))).toContain('Test Partial Content')
    expect(await readFile(pathJoin('./dist/nextjs/simple-test.mdx'))).not.toContain(
      '<Include src="_partials/test-partial" />',
    )
  })

  test('Invalid partial src fails the build', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Simple Test', href: '/docs/simple-test' }],
        }),
      },
      {
        path: './docs/simple-test.mdx',
        content: `---
title: Simple Test
---

<Include src="_partials/test-partial" />

# Simple Test Page`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    expect(output).toContain(`warning Partial /docs/_partials/test-partial.mdx not found`)
  })

  test('Circular partial dependencies should throw an error', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Simple Test', href: '/docs/simple-test' }],
        }),
      },
      {
        path: './docs/_partials/test-partial-1.mdx',
        content: `<Include src="_partials/test-partial-1" />`,
      },
      {
        path: './docs/simple-test.mdx',
        content: `---
title: Simple Test
---

<Include src="_partials/test-partial-1" />

# Simple Test Page`,
      },
    ])

    const promise = build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    await expect(promise).rejects.toThrow(`Circular dependency detected`)
  })

  test('Nested partials should work (partial inside a partial)', async () => {
    const { tempDir, readFile } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Test Page', href: '/docs/test-page' }],
        }),
      },
      {
        path: './docs/_partials/level-2-partial.mdx',
        content: `## Level 2 Content

This is content from the nested partial.`,
      },
      {
        path: './docs/_partials/level-1-partial.mdx',
        content: `## Level 1 Content

<Include src="_partials/level-2-partial" />

More content after nested partial.`,
      },
      {
        path: './docs/test-page.mdx',
        content: `---
title: Test Page
description: Testing nested partials
---

## Test Page

<Include src="_partials/level-1-partial" />

End of page.`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    expect(output).toBe('')

    // Verify the content was properly embedded
    const testPageContent = await readFile('./dist/test-page.mdx')

    // Should contain content from level 1 partial
    expect(testPageContent).toContain('## Level 1 Content')
    expect(testPageContent).toContain('More content after nested partial')

    // Should contain content from level 2 partial (nested)
    expect(testPageContent).toContain('## Level 2 Content')
    expect(testPageContent).toContain('This is content from the nested partial')

    // Should contain the page's own content
    expect(testPageContent).toContain('# Test Page')
    expect(testPageContent).toContain('End of page')

    // Should NOT contain any Include tags (they should all be resolved)
    expect(testPageContent).not.toContain('<Include')
  })

  test('Nested partials should validate links correctly', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Test Page', href: '/docs/test-page' },
            { title: 'Target Page', href: '/docs/target-page' },
          ],
        }),
      },
      {
        path: './docs/_partials/nested-with-link.mdx',
        content: `Check out [Target Page](/docs/target-page) for more info.`,
      },
      {
        path: './docs/_partials/parent-partial.mdx',
        content: `## Parent Content

<Include src="_partials/nested-with-link" />

Also see [Target Page](/docs/target-page#heading).`,
      },
      {
        path: './docs/test-page.mdx',
        content: `---
title: Test Page
description: Testing nested partial link validation
---

<Include src="_partials/parent-partial" />`,
      },
      {
        path: './docs/target-page.mdx',
        content: `---
title: Target Page
description: Target
---

## Heading

Content here.`,
      },
    ])

    // This should pass - all links are valid
    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    expect(output).toBe('')
  })

  test('Nested partials should detect invalid links', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Test Page', href: '/docs/test-page' }],
        }),
      },
      {
        path: './docs/_partials/nested-with-bad-link.mdx',
        content: `Check out [Non-existent Page](/docs/does-not-exist) for more info.`,
      },
      {
        path: './docs/_partials/parent-partial.mdx',
        content: `<Include src="_partials/nested-with-bad-link" />`,
      },
      {
        path: './docs/test-page.mdx',
        content: `---
title: Test Page
---

<Include src="_partials/parent-partial" />`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    // Should detect the invalid link in the nested partial
    expect(output).toContain('does-not-exist')
  })

  test('Nested partials should detect invalid hash links', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Test Page', href: '/docs/test-page' },
            { title: 'Target Page', href: '/docs/target-page' },
          ],
        }),
      },
      {
        path: './docs/_partials/nested-with-bad-hash.mdx',
        content: `See [Target Section](/docs/target-page#non-existent-heading).`,
      },
      {
        path: './docs/_partials/parent-partial.mdx',
        content: `<Include src="_partials/nested-with-bad-hash" />`,
      },
      {
        path: './docs/test-page.mdx',
        content: `---
title: Test Page
---

<Include src="_partials/parent-partial" />`,
      },
      {
        path: './docs/target-page.mdx',
        content: `---
title: Target Page
---

## Actual Heading

Content here.`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    // Should detect the invalid hash in the nested partial
    expect(output).toContain('non-existent-heading')
  })

  test('Deeply nested partials (3 levels) should work', async () => {
    const { tempDir, readFile } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Test Page', href: '/docs/test-page' }],
        }),
      },
      {
        path: './docs/_partials/level-3-partial.mdx',
        content: `### Level 3 Content

This is the deepest level.`,
      },
      {
        path: './docs/_partials/level-2-partial.mdx',
        content: `## Level 2 Content

<Include src="_partials/level-3-partial" />

Back to level 2.`,
      },
      {
        path: './docs/_partials/level-1-partial.mdx',
        content: `## Level 1 Content

<Include src="_partials/level-2-partial" />

Back to level 1.`,
      },
      {
        path: './docs/test-page.mdx',
        content: `---
title: Test Page
description: Testing deeply nested partials
---

## Test Page

<Include src="_partials/level-1-partial" />

End of page.`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    expect(output).toBe('')

    // Verify the content was properly embedded from all levels
    const testPageContent = await readFile('./dist/test-page.mdx')

    // Should contain content from all three levels
    expect(testPageContent).toContain('## Level 1 Content')
    expect(testPageContent).toContain('Back to level 1')
    expect(testPageContent).toContain('## Level 2 Content')
    expect(testPageContent).toContain('Back to level 2')
    expect(testPageContent).toContain('### Level 3 Content')
    expect(testPageContent).toContain('This is the deepest level')

    // Should NOT contain any Include tags
    expect(testPageContent).not.toContain('<Include')
  })

  test(`Warning if <Include /> src doesn't start with "_partials/" or relative path`, async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Simple Test', href: '/docs/simple-test' }],
        }),
      },
      {
        path: './docs/simple-test.mdx',
        content: `---
title: Simple Test
---

<Include src="test-partial" />

# Simple Test Page`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    expect(output).toContain(
      `warning <Include /> prop "src" must start with "_partials/" (global) or "./_partials/" or "../_partials/" (relative)`,
    )
  })

  test('Relative partial - basic ./_partials inclusion', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Billing Page', href: '/docs/billing/for-b2c' }],
        }),
      },
      {
        path: './docs/billing/_partials/local-partial.mdx',
        content: `This is a local partial content`,
      },
      {
        path: './docs/billing/for-b2c.mdx',
        content: `---
title: Billing Page
---

<Include src="./_partials/local-partial" />

# Billing Page`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    const content = await readFile(pathJoin('./dist/billing/for-b2c.mdx'))
    expect(content).toContain('This is a local partial content')
    expect(content).not.toContain('<Include src="./_partials/local-partial" />')
  })

  test('Relative partial - parent directory ../_partials inclusion', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Deep Page', href: '/docs/billing/plans/premium' }],
        }),
      },
      {
        path: './docs/billing/_partials/shared-content.mdx',
        content: `Shared billing content from parent directory`,
      },
      {
        path: './docs/billing/plans/premium.mdx',
        content: `---
title: Premium Plan
---

<Include src="../_partials/shared-content" />

# Premium Plan Details`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    const content = await readFile(pathJoin('./dist/billing/plans/premium.mdx'))
    expect(content).toContain('Shared billing content from parent directory')
    expect(content).not.toContain('<Include src="../_partials/shared-content" />')
  })

  test('Relative partial - multiple levels up ../../_partials inclusion', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Deep Page', href: '/docs/billing/plans/enterprise/features' }],
        }),
      },
      {
        path: './docs/billing/_partials/enterprise-features.mdx',
        content: `Enterprise features from billing folder`,
      },
      {
        path: './docs/billing/plans/enterprise/features.mdx',
        content: `---
title: Enterprise Features
---

<Include src="../../_partials/enterprise-features" />

# Features List`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    const content = await readFile(pathJoin('./dist/billing/plans/enterprise/features.mdx'))
    expect(content).toContain('Enterprise features from billing folder')
    expect(content).not.toContain('<Include src="../../_partials/enterprise-features" />')
  })

  test('Nested relative partials - relative partial includes another relative partial', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Test Page', href: '/docs/guides/test' }],
        }),
      },
      {
        path: './docs/guides/_partials/nested-child.mdx',
        content: `## Nested Child Content`,
      },
      {
        path: './docs/guides/_partials/parent-partial.mdx',
        content: `## Parent Partial

<Include src="../_partials/nested-child" />

End of parent partial`,
      },
      {
        path: './docs/guides/test.mdx',
        content: `---
title: Test Page
---

<Include src="./_partials/parent-partial" />

# Test Page`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    const content = await readFile(pathJoin('./dist/guides/test.mdx'))
    expect(content).toContain('## Parent Partial')
    expect(content).toContain('## Nested Child Content')
    expect(content).toContain('End of parent partial')
    expect(content).not.toContain('<Include')
  })

  test('Nested relative partials - relative partial includes global partial', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Test Page', href: '/docs/guides/test' }],
        }),
      },
      {
        path: './docs/_partials/global-shared.mdx',
        content: `Global shared content`,
      },
      {
        path: './docs/guides/_partials/local-with-global.mdx',
        content: `## Local Partial

<Include src="_partials/global-shared" />

End of local partial`,
      },
      {
        path: './docs/guides/test.mdx',
        content: `---
title: Test Page
---

<Include src="./_partials/local-with-global" />

# Test Page`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    const content = await readFile(pathJoin('./dist/guides/test.mdx'))
    expect(content).toContain('## Local Partial')
    expect(content).toContain('Global shared content')
    expect(content).toContain('End of local partial')
    expect(content).not.toContain('<Include')
  })

  test('Relative partial - going up many levels ../../../../_partials inclusion', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Deep Page', href: '/docs/guides/features/advanced/deep/page' }],
        }),
      },
      {
        path: './docs/_partials/shared-content.mdx',
        content: `Top-level shared content from root partials folder`,
      },
      {
        path: './docs/guides/features/advanced/deep/page.mdx',
        content: `---
title: Deep Nested Page
---

<Include src="../../../../_partials/shared-content" />

# Deep Nested Content`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    const content = await readFile(pathJoin('./dist/guides/features/advanced/deep/page.mdx'))
    expect(content).toContain('Top-level shared content from root partials folder')
    expect(content).not.toContain('<Include src="../../../../_partials/shared-content" />')
  })

  test('Relative partial - going into another folder ../../xyz/abc/_partials inclusion', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Test Page', href: '/docs/billing/plans/page' }],
        }),
      },
      {
        path: './docs/authentication/strategies/_partials/oauth-config.mdx',
        content: `OAuth configuration details from authentication folder`,
      },
      {
        path: './docs/billing/plans/page.mdx',
        content: `---
title: Billing Plans
---

<Include src="../../authentication/strategies/_partials/oauth-config" />

# Plan Configuration`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    const content = await readFile(pathJoin('./dist/billing/plans/page.mdx'))
    expect(content).toContain('OAuth configuration details from authentication folder')
    expect(content).not.toContain('<Include src="../../authentication/strategies/_partials/oauth-config" />')
  })

  test('Error case - relative partial not found', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Test Page', href: '/docs/guides/test' }],
        }),
      },
      {
        path: './docs/guides/test.mdx',
        content: `---
title: Test Page
---

<Include src="./_partials/nonexistent" />

# Test Page`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    expect(output).toContain('warning Partial')
    expect(output).toContain('not found')
  })

  test('Relative partial works with SDK-scoped documents', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'SDK Test', href: '/docs/guides/sdk-test' }],
        }),
      },
      {
        path: './docs/guides/_partials/sdk-content.mdx',
        content: `SDK-specific local content`,
      },
      {
        path: './docs/guides/sdk-test.mdx',
        content: `---
title: SDK Test
sdk: react, nextjs
---

<Include src="./_partials/sdk-content" />

# SDK Test Page`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react', 'nextjs'],
      }),
    )

    const reactContent = await readFile(pathJoin('./dist/react/guides/sdk-test.mdx'))
    expect(reactContent).toContain('SDK-specific local content')
    expect(reactContent).not.toContain('<Include src="./_partials/sdk-content" />')

    const nextjsContent = await readFile(pathJoin('./dist/nextjs/guides/sdk-test.mdx'))
    expect(nextjsContent).toContain('SDK-specific local content')
    expect(nextjsContent).not.toContain('<Include src="./_partials/sdk-content" />')
  })

  test('Should validate heading within a partial', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Simple Test', href: '/docs/test-page-1' },
            { title: 'Test Page 2', href: '/docs/test-page-2' },
          ],
        }),
      },
      {
        path: './docs/_partials/test-partial.mdx',
        content: `## Heading`,
      },
      {
        path: './docs/test-page-1.mdx',
        content: `---
title: Test Page 1
description: This is a test page
---

<Include src="_partials/test-partial" />`,
      },
      {
        path: './docs/test-page-2.mdx',
        content: `---
title: Test Page 2
description: This is a test page
---

[Test Page](/docs/test-page-1#heading)`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    expect(output).not.toContain(`warning Hash "heading" not found in /docs/test-page-1`)
    expect(output).toBe('')
  })
})

describe('GFM Support', () => {
  test('Checklist in a doc is preserved in the output', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Checklist Test', href: '/docs/checklist-test' }],
        }),
      },
      {
        path: './docs/checklist-test.mdx',
        content: `---
title: Checklist Test
description: Testing GFM task lists
---

## Checklist

- [ ] First task
- [x] Second task`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    expect(output).toBe('')

    const result = await readFile(pathJoin('./dist/checklist-test.mdx'))
    expect(result).toContain('* [ ] First task')
    expect(result).toContain('* [x] Second task')
  })

  test('Checklist inside a partial is preserved when embedded', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Checklist Test', href: '/docs/checklist-test' }],
        }),
      },
      {
        path: './docs/_partials/checklist.mdx',
        content: `- [ ] Update DNS records
- [x] Generate SSL certificates`,
      },
      {
        path: './docs/checklist-test.mdx',
        content: `---
title: Checklist Test
description: Testing GFM task lists inside partials
---

## Checklist

<Include src="_partials/checklist" />`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    expect(output).toBe('')

    const result = await readFile(pathJoin('./dist/checklist-test.mdx'))
    expect(result).toContain('* [ ] Update DNS records')
    expect(result).toContain('* [x] Generate SSL certificates')
  })
})

describe('Codeblock URL Validation', () => {
  test('Warn if clerk.com/docs URL in code block comment points to non-existent page', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Simple Test', href: '/docs/simple-test' }],
        }),
      },
      {
        path: './docs/simple-test.mdx',
        content: `---
title: Simple Test
---

\`\`\`ts
// Visit https://clerk.com/docs/non-existent-page for more info
const x = 1
\`\`\`

# Simple Test Page`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    expect(output).toContain(
      'warning Matching file not found for path: https://clerk.com/docs/non-existent-page. Expected file to exist at /docs/non-existent-page.mdx',
    )
  })

  test('No warning if clerk.com/docs URL in code block comment points to valid page', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Simple Test', href: '/docs/simple-test' },
            { title: 'Other Page', href: '/docs/other-page' },
          ],
        }),
      },
      {
        path: './docs/simple-test.mdx',
        content: `---
title: Simple Test
---

\`\`\`ts
// Visit https://clerk.com/docs/other-page for more info
const x = 1
\`\`\`

# Simple Test Page`,
      },
      {
        path: './docs/other-page.mdx',
        content: `---
title: Other Page
---

# Other Page`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    expect(output).not.toContain('warning Matching file not found')
  })

  test('Warn if clerk.com/docs URL in code block comment has invalid hash', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Simple Test', href: '/docs/simple-test' },
            { title: 'Other Page', href: '/docs/other-page' },
          ],
        }),
      },
      {
        path: './docs/simple-test.mdx',
        content: `---
title: Simple Test
---

\`\`\`ts
// See https://clerk.com/docs/other-page#non-existent-hash
const x = 1
\`\`\`

# Simple Test Page`,
      },
      {
        path: './docs/other-page.mdx',
        content: `---
title: Other Page
---

# Other Page`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    expect(output).toContain('warning Hash "non-existent-hash" not found in /docs/other-page')
  })

  test('Validate multiple clerk.com/docs URLs in the same code block', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Simple Test', href: '/docs/simple-test' },
            { title: 'Valid Page', href: '/docs/valid-page' },
          ],
        }),
      },
      {
        path: './docs/simple-test.mdx',
        content: `---
title: Simple Test
---

\`\`\`ts
// See https://clerk.com/docs/valid-page
// See https://clerk.com/docs/invalid-page
\`\`\`

# Simple Test Page`,
      },
      {
        path: './docs/valid-page.mdx',
        content: `---
title: Valid Page
---

# Valid Page`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    expect(output).not.toContain('warning Matching file not found for path: https://clerk.com/docs/valid-page')
    expect(output).toContain(
      'warning Matching file not found for path: https://clerk.com/docs/invalid-page. Expected file to exist at /docs/invalid-page.mdx',
    )
  })

  test('Validate clerk.com/docs URLs with hash fragment pointing to valid heading', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Simple Test', href: '/docs/simple-test' },
            { title: 'Other Page', href: '/docs/other-page' },
          ],
        }),
      },
      {
        path: './docs/simple-test.mdx',
        content: `---
title: Simple Test
---

\`\`\`ts
// See https://clerk.com/docs/other-page#valid-section
const x = 1
\`\`\`

# Simple Test Page`,
      },
      {
        path: './docs/other-page.mdx',
        content: `---
title: Other Page
---

# Other Page

## Valid Section`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    expect(output).not.toContain('warning Matching file not found')
    expect(output).not.toContain('warning Hash')
  })
})

describe('Link Validation and Processing', () => {
  test('warns for rendered absolute same-origin links but not code blocks or redirect shortcuts', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Simple Test', href: '/docs/simple-test' }],
        }),
      },
      {
        path: './docs/simple-test.mdx',
        content: `---
title: Simple Test
---

[Support](https://clerk.com/contact/support)
[Discord](https://clerk.com/discord)

\`\`\`text
https://clerk.com/contact/support
\`\`\``,
      },
      {
        path: './typedoc/generated.mdx',
        content: '[Generated link](https://clerk.com/contact/support)',
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    expect(output).toContain(
      'warning Same-origin Clerk link must be relative. Replace https://clerk.com/contact/support with /contact/support',
    )
    expect(output.match(/Same-origin Clerk link must be relative/g)).toHaveLength(1)
  })

  test('Fail if link is to non-existent page', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Simple Test', href: '/docs/simple-test' }],
        }),
      },
      {
        path: './docs/simple-test.mdx',
        content: `---
title: Simple Test
---

[Non Existent Page](/docs/non-existent-page)

# Simple Test Page`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    expect(output).toContain(
      `warning Matching file not found for path: /docs/non-existent-page. Expected file to exist at /docs/non-existent-page.mdx`,
    )
  })

  test('Validate link between two pages is valid', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Simple Test', href: '/docs/simple-test' }],
        }),
      },
      {
        path: './docs/simple-test.mdx',
        content: `---
title: Simple Test
---

[Core Page](/docs/core-page)

# Simple Test Page`,
      },
      {
        path: './docs/core-page.mdx',
        content: `---
title: Core Page
---

# Core Page`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    expect(output).not.toContain(`warning Doc /docs/core-page not found`)
  })

  test('Warn if link is to existent page but with invalid hash', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Simple Test', href: '/docs/simple-test' }],
        }),
      },
      {
        path: './docs/simple-test.mdx',
        content: `---
title: Simple Test
---

[Simple Test](/docs/simple-test#non-existent-hash)

# Simple Test Page`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    expect(output).toContain(`warning Hash "non-existent-hash" not found in /docs/simple-test`)
  })

  test('Warn only once for broken hash in SDK-scoped doc', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            {
              title: 'SDK Group',
              items: [{ title: 'SDK Doc', href: '/docs/sdk-doc' }],
            },
            { title: 'Target', href: '/docs/target' },
          ],
        }),
      },
      {
        path: './docs/sdk-doc.mdx',
        content: `---
title: SDK Doc
sdk: nextjs, react
---

[Target](/docs/target#non-existent-hash)

# SDK Doc Page`,
      },
      {
        path: './docs/target.mdx',
        content: `---
title: Target
---

# Target Page`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['nextjs', 'react'],
      }),
    )

    const hashWarning = 'Hash "non-existent-hash" not found in /docs/target'
    // Should contain the warning
    expect(output).toContain(hashWarning)
    // But only once — not duplicated per SDK variant
    const occurrences = output!.split(hashWarning).length - 1
    expect(occurrences).toBe(1)
  })

  test('Pick up on id in heading for hash alias', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Simple Test', href: '/docs/simple-test' },
            { title: 'Headings', href: '/docs/headings' },
          ],
        }),
      },
      {
        path: './docs/headings.mdx',
        content: `---
title: Headings
---

# test {{ toc: false, id: 'my-heading' }}`,
      },
      {
        path: './docs/simple-test.mdx',
        content: `---
title: Simple Test
---

[Headings](/docs/headings#my-heading)`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    expect(output).not.toContain(`warning Hash "my-heading" not found in /docs/headings`)
  })

  test('should validate hashes in links to distinct variant sdk scoped guides', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'API Doc', href: '/docs/api-doc' },
            { title: 'Page 2', href: '/docs/page-2' },
          ],
        }),
      },
      {
        path: './docs/api-doc.mdx',
        content: `---
title: API Documentation
description: x
sdk: nextjs
---

## API Documentation`,
      },
      {
        path: './docs/api-doc.react.mdx',
        content: `---
title: API Documentation for React
description: x
sdk: react
---

## React`,
      },
      {
        path: './docs/page-2.mdx',
        content: `---
title: Page 2
description: x
---

[API Doc](/docs/api-doc#react)`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react', 'nextjs'],
      }),
    )

    // The distinct react variant supplies the anchor, so the union check stays
    // quiet — but the unscoped page also renders for nextjs readers, who land on
    // the nextjs variant, where the anchor doesn't exist.
    expect(output).not.toContain('warning Hash "react" not found in /docs/api-doc')
    expect(output).not.toContain('warning Hash "react" not found in the react variant of /docs/api-doc')
    expect(output).toContain('warning Hash "react" not found in the nextjs variant of /docs/api-doc')
  })

  test('should validate hashes in sdk specific links to distinct variant sdk scoped guides', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'API Doc', href: '/docs/api-doc' },
            { title: 'Page 2', href: '/docs/page-2' },
          ],
        }),
      },
      {
        path: './docs/api-doc.mdx',
        content: `---
title: API Documentation
description: x
sdk: nextjs
---

## API Documentation`,
      },
      {
        path: './docs/api-doc.react.mdx',
        content: `---
title: API Documentation for React
description: x
sdk: react
---

## React`,
      },
      {
        path: './docs/page-2.mdx',
        content: `---
title: Page 2
description: x
---

[API Doc](/docs/react/api-doc#react)`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react', 'nextjs'],
      }),
    )

    expect(output).toBe('')
  })

  test('Swap out links for <SDKLink /> when a link points to an sdk generated guide', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'SDK Filtered Page', href: '/docs/sdk-filtered-page' },
            { title: 'Core Page', href: '/docs/core-page' },
          ],
        }),
      },
      {
        path: './docs/sdk-filtered-page.mdx',
        content: `---
title: SDK Filtered Page
sdk: react, nextjs
---

SDK filtered page`,
      },
      {
        path: './docs/core-page.mdx',
        content: `---
title: Core Page
---

# Core page

[SDK Filtered Page](/docs/sdk-filtered-page)
`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react', 'nextjs'],
      }),
    )

    expect(await readFile(pathJoin('./dist/core-page.mdx'))).toContain(
      `<SDKLink href="/docs/:sdk:/sdk-filtered-page" sdks={["react","nextjs"]}>SDK Filtered Page</SDKLink>`,
    )
  })

  test('Should swap out links for <SDKLink /> in partials', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'SDK Filtered Page', href: '/docs/sdk-filtered-page' },
            { title: 'Core Page', href: '/docs/core-page' },
          ],
        }),
      },
      {
        path: './docs/sdk-filtered-page.mdx',
        content: `---
title: SDK Filtered Page
sdk: react, nextjs
---

SDK filtered page`,
      },
      {
        path: './docs/_partials/links.mdx',
        content: `[SDK Filtered Page](/docs/sdk-filtered-page)`,
      },
      {
        path: './docs/core-page.mdx',
        content: `---
title: Core Page
---

# Core page

<Include src="_partials/links" />
`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react', 'nextjs'],
      }),
    )

    expect(await readFile(pathJoin('./dist/core-page.mdx'))).toContain(
      `<SDKLink href="/docs/:sdk:/sdk-filtered-page" sdks={["react","nextjs"]}>SDK Filtered Page</SDKLink>`,
    )
  })

  test('Should swap out links for <SDKLink /> inside a component', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'SDK Filtered Page', href: '/docs/sdk-filtered-page' },
            { title: 'Core Page', href: '/docs/core-page' },
          ],
        }),
      },
      {
        path: './docs/sdk-filtered-page.mdx',
        content: `---
title: SDK Filtered Page
sdk: react, nextjs
---

SDK filtered page`,
      },
      {
        path: './docs/core-page.mdx',
        content: `---
title: Core Page
---

# Core page

<Properties>
  - afterMultiSessionSingleSignOutUrl
  - string

  go use [SDK Filtered Page](/docs/sdk-filtered-page)
</Properties>
`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react', 'nextjs'],
      }),
    )

    expect(await readFile(pathJoin('./dist/core-page.mdx'))).toContain(
      `<SDKLink href="/docs/:sdk:/sdk-filtered-page" sdks={["react","nextjs"]}>SDK Filtered Page</SDKLink>`,
    )
  })

  test('should correctly handle links with anchors to specific sections of documents', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Source Document', href: '/docs/source-document' },
            { title: 'Target Document', href: '/docs/target-document' },
          ],
        }),
      },
      {
        path: './docs/source-document.mdx',
        content: `---
title: Source Document
---

# Source Document

[Link to Section 1](/docs/target-document#section-1)
[Link to Section 2](/docs/target-document#section-2)
[Link to Invalid Section](/docs/target-document#invalid-section)`,
      },
      {
        path: './docs/target-document.mdx',
        content: `---
title: Target Document
---

# Target Document

## Section 1

Content for section 1.

## Section 2

Content for section 2.`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    // Valid links should work without warnings
    expect(output).not.toContain('warning Hash "section-1" not found')
    expect(output).not.toContain('warning Hash "section-2" not found')

    // Invalid link should produce a warning
    expect(output).toContain('warning Hash "invalid-section" not found in /docs/target-document')
  })

  test('if the contents of a link starts with a ` and ends with a ` it should inject the code prop', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Link with code', href: '/docs/link-with-code' },
            { title: 'Sign In', href: '/docs/components/sign-in' },
          ],
        }),
      },
      {
        path: './docs/components/sign-in.mdx',
        content: `---
title: Sign In
description: Sign In component
sdk: react, nextjs
---

\`\`\`js
const x = 'y'
\`\`\`
`,
      },
      {
        path: './docs/link-with-code.mdx',
        content: `---
title: Link with code
description: Link with code
---
- [\`<SignIn />\`](/docs/components/sign-in)
`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react', 'nextjs'],
      }),
    )

    expect(output).toBe('')

    expect(await readFile(pathJoin('./dist/link-with-code.mdx'))).toContain(
      `<SDKLink href="/docs/:sdk:/components/sign-in" sdks={["react","nextjs"]} code={true}>\\<SignIn /></SDKLink>`,
    )
  })

  test('if the contents of a link starts with a ` and ends with a ` it should inject the code prop (when in a partial)', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Link with code', href: '/docs/link-with-code' },
            { title: 'Sign In', href: '/docs/components/sign-in' },
          ],
        }),
      },
      {
        path: './docs/components/sign-in.mdx',
        content: `---
title: Sign In
description: Sign In component
sdk: react, nextjs
---

\`\`\`js
const x = 'y'
\`\`\`
`,
      },
      {
        path: './docs/_partials/links.mdx',
        content: `[\`<SignIn />\`](/docs/components/sign-in)`,
      },
      {
        path: './docs/link-with-code.mdx',
        content: `---
title: Link with code
description: Link with code
---
- <Include src="_partials/links" />
`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react', 'nextjs'],
      }),
    )

    expect(output).toBe('')

    expect(await readFile(pathJoin('./dist/link-with-code.mdx'))).toContain(
      `<SDKLink href="/docs/:sdk:/components/sign-in" sdks={["react","nextjs"]} code={true}>\\<SignIn /></SDKLink>`,
    )
  })

  test('Links with only a hash to the same page are valid', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Page 1', href: '/docs/page-1' }],
        }),
      },
      {
        path: './docs/page-1.mdx',
        content: `---
title: Page 1
description: This is a test page
---

## Heading

[Valid Link to self](#heading)`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    expect(output).toBe('')
  })

  test('Invalid Links with only a hash to the same page should be reported', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Page 1', href: '/docs/page-1' }],
        }),
      },
      {
        path: './docs/page-1.mdx',
        content: `---
title: Page 1
description: This is a test page
---

[Invalid Link to self](#invalid-heading)`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    expect(output).toContain(`warning Hash "invalid-heading" not found in /docs/page-1`)
  })

  test('Should skip swapping out <SDKLink /> when the link is in a <Cards /> component', async () => {
    const { tempDir, readFile } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Page', href: '/docs/index' },
            { title: 'Standard Card', href: '/docs/standard-card' },
            { title: 'SDK Scoped Page', href: '/docs/sdk-scoped-page' },
          ],
        }),
      },
      {
        path: './docs/standard-card.mdx',
        content: `---
title: Standard Card
description: Just a standard card
---

## Standard Card`,
      },
      {
        path: './docs/sdk-scoped-page.mdx',
        content: `---
title: SDK Scoped Page
description: A card that is scoped to a specific SDK
sdk: react
---

## SDK Scoped Page`,
      },
      {
        path: './docs/index.mdx',
        content: `---
title: Page
description: A page that contains cards
---

<Cards>
  - [Standard card](/docs/standard-card.mdx)
  - Just a standard car

  ---

  - [SDK Scoped Card](/docs/sdk-scoped-page.mdx)
  - A card that is scoped to a specific SDK
</Cards>`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    expect(output).toBe('')

    const indexContent = await readFile('./dist/index.mdx')

    expect(indexContent).toContain('* [Standard card](/docs/standard-card)')
    expect(indexContent).toContain('* [SDK Scoped Card](/docs/sdk-scoped-page)')
  })

  test('Url hash links should be included when swapping out sdk scoped links to <SDKLink />', async () => {
    const { tempDir, readFile } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Page 1', href: '/docs/page-1' },
            { title: 'Page 2', href: '/docs/page-2' },
          ],
        }),
      },
      {
        path: './docs/page-1.mdx',
        content: `---
title: Page 1
description: This is a test page
sdk: react, nextjs
---

## Content
`,
      },
      {
        path: './docs/page-2.mdx',
        content: `---
title: Page 2
description: This is a test page
---

[Hash Link](/docs/page-1#content)`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react', 'nextjs'],
      }),
    )

    expect(output).toBe('')

    const page2Content = await readFile('./dist/page-2.mdx')
    expect(page2Content).toContain(
      '<SDKLink href="/docs/:sdk:/page-1#content" sdks={["react","nextjs"]}>Hash Link</SDKLink>',
    )
  })

  test('Should not inject sdk scoping for links to the same sdk', async () => {
    const { tempDir, readFile } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Doc 1', href: '/docs/doc-1' },
            { title: 'Doc 2', href: '/docs/doc-2' },
          ],
        }),
      },
      {
        path: './docs/doc-1.mdx',
        content: `---
title: Doc 1
sdk: react
---

Doc 1`,
      },
      {
        path: './docs/doc-2.mdx',
        content: `---
title: Doc 2
sdk: react
---

[Link to doc 1](/docs/doc-1)`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    expect(await readFile('./dist/doc-2.mdx')).toBe(`---
title: Doc 2
sdk: react
sdkScoped: "true"
canonical: /docs/doc-2
availableSdks: react
notAvailableSdks: ""
activeSdk: react
sourceFile: /docs/doc-2.mdx
---

[Link to doc 1](/docs/doc-1)
`)
  })

  test('Should not inject SDKLink when non-sdk scoped page links to a manifest.<sdk>.json page without sdk frontmatter', async () => {
    const { tempDir, readFile } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Page A', href: '/docs/page-a' }],
        }),
      },
      {
        path: './docs/manifest.react.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Page B', href: '/docs/page-b' }],
        }),
      },
      {
        path: './docs/page-a.mdx',
        content: `---
title: Page A
description: A non-sdk scoped page
---

[Link to Page B](/docs/page-b)
`,
      },
      {
        path: './docs/page-b.mdx',
        content: `---
title: Page B
description: Another non-sdk scoped page
---

Page B content`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react', 'nextjs'],
      }),
    )

    expect(output).toBe('')

    const pageBContent = await readFile('./dist/page-a.mdx')
    expect(pageBContent).not.toContain('<SDKLink')
    expect(pageBContent).toContain('[Link to Page B](/docs/page-b)')
  })

  test('Should not inject SDKLink when linking to a page that only has sdk scoping inherited from a manifest.<sdk>.json, not from frontmatter', async () => {
    const { tempDir, readFile } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            {
              title: 'Group A',
              items: [{ title: 'Page A', href: '/docs/page-a' }],
            },
          ],
        }),
      },
      {
        path: './docs/manifest.react.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Page B', href: '/docs/page-b' }],
        }),
      },
      {
        path: './docs/page-a.mdx',
        content: `---
title: Page A
description: An sdk scoped page
sdk: nextjs, react
---

[Link to Page B](/docs/page-b)
`,
      },
      {
        path: './docs/page-b.mdx',
        content: `---
title: Page B
description: A page listed only in manifest.react.json, without sdk frontmatter
---

Page B content`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['nextjs', 'react'],
      }),
    )

    expect(output).toBe('')

    const content = await readFile('./dist/nextjs/page-a.mdx')
    expect(content).not.toContain('<SDKLink')
    expect(content).toContain('[Link to Page B](/docs/page-b)')
  })

  test('Reference-style link to SDK-scoped doc is swapped to <SDKLink /> with scoping', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'SDK Filtered Page', href: '/docs/sdk-filtered-page' },
            { title: 'Core Page', href: '/docs/core-page' },
          ],
        }),
      },
      {
        path: './docs/sdk-filtered-page.mdx',
        content: `---
title: SDK Filtered Page
description: Scoped page
sdk: react, nextjs
---

## Heading
`,
      },
      {
        path: './docs/core-page.mdx',
        content: `---
title: Core Page
description: Core page
---

# Core page

This is a [SDK Filtered Page][sdk-ref].

[sdk-ref]: /docs/sdk-filtered-page`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react', 'nextjs'],
      }),
    )

    const content = await readFile(pathJoin('./dist/core-page.mdx'))
    expect(content).toContain(
      `<SDKLink href="/docs/:sdk:/sdk-filtered-page" sdks={["react","nextjs"]}>SDK Filtered Page</SDKLink>`,
    )
  })

  test('Reference-style link with hash to SDK-scoped doc preserves hash in <SDKLink />', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'SDK Filtered Page', href: '/docs/sdk-filtered-page' },
            { title: 'Core Page', href: '/docs/core-page' },
          ],
        }),
      },
      {
        path: './docs/sdk-filtered-page.mdx',
        content: `---
title: SDK Filtered Page
description: Scoped page
sdk: react, nextjs
---

## Custom Heading
`,
      },
      {
        path: './docs/core-page.mdx',
        content: `---
title: Core Page
description: Core page
---

# Core page

See [SDK Filtered Page][sdk-ref].

[sdk-ref]: /docs/sdk-filtered-page#custom-heading`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react', 'nextjs'],
      }),
    )

    const content = await readFile(pathJoin('./dist/core-page.mdx'))
    expect(content).toContain(
      `<SDKLink href="/docs/:sdk:/sdk-filtered-page#custom-heading" sdks={["react","nextjs"]}>SDK Filtered Page</SDKLink>`,
    )
  })

  test('Reference-style link to core doc stays as normal link and validates', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Core Target', href: '/docs/core-target' },
            { title: 'Core Page', href: '/docs/core-page' },
          ],
        }),
      },
      {
        path: './docs/core-target.mdx',
        content: `---
title: Core Target
description: Target doc
---

## Core Target`,
      },
      {
        path: './docs/core-page.mdx',
        content: `---
title: Core Page
description: Core page
---

## Core page

See [Core Target][core-ref].

[core-ref]: /docs/core-target`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react', 'nextjs'],
      }),
    )

    expect(output).toBe('')
    const content = await readFile(pathJoin('./dist/core-page.mdx'))
    expect(content).toContain('[Core Target](/docs/core-target)')
  })

  test('Allow the author to point directly to a specific SDK variant of a sdk scoped doc', async () => {
    const { tempDir, readFile } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Doc 1', href: '/docs/doc-1' },
            { title: 'Doc 2', href: '/docs/doc-2' },
          ],
        }),
      },
      {
        path: './docs/doc-1.mdx',
        content: `---
title: Doc 1
description: x
sdk: nextjs, react, expo
---

## Doc 1

Documentation specific to Next.js`,
      },

      {
        path: './docs/doc-2.mdx',
        content: `---
title: Doc 2
description: x
---

[Link to specific variant of doc 1](/docs/react/doc-1)
`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['nextjs', 'react', 'expo'],
      }),
    )

    expect(output).toBe('')

    expect(await readFile('./dist/doc-2.mdx')).toContain(
      `<SDKLink href="/docs/react/doc-1" sdks={["nextjs","react","expo"]}>Link to specific variant of doc 1</SDKLink>`,
    )
  })

  test('Allow the author to point directly to a specific SDK variant of a sdk scoped doc from within a Cards component', async () => {
    const { tempDir, readFile } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Doc 1', href: '/docs/quickstart' },
            { title: 'Doc 2', href: '/docs/doc-2' },
          ],
        }),
      },
      {
        path: './docs/quickstart.mdx',
        content: `---
title: Doc 1
description: x
sdk: nextjs
---

## Doc 1

Documentation specific to Next.js`,
      },
      {
        path: './docs/quickstart.react.mdx',
        content: `---
title: Doc 1 for React
description: x
sdk: react
---

## Doc 1 for React
`,
      },
      {
        path: './docs/doc-2.mdx',
        content: `---
title: Doc 2
description: x
---

<Cards>
  - [Next.js](/docs/nextjs/quickstart)
  - Easily add secure, beautiful, and fast authentication to Next.js with Clerk.

  ---

  - [React](/docs/react/quickstart)
  - Get started installing and initializing Clerk in a new React + Vite app.
</Cards>
`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['nextjs', 'react', 'expo'],
      }),
    )

    expect(output).toBe('')

    expect(await readFile('./dist/doc-2.mdx')).toBe(
      `---
title: Doc 2
description: x
sdkScoped: "false"
canonical: /docs/doc-2
sourceFile: /docs/doc-2.mdx
---

<Cards>
  * [Next.js](/docs/nextjs/quickstart)
  * Easily add secure, beautiful, and fast authentication to Next.js with Clerk.

  ***

  * [React](/docs/react/quickstart)
  * Get started installing and initializing Clerk in a new React + Vite app.
</Cards>
`,
    )
  })

  test('Should embed links in sdk scoped docs', async () => {
    const { tempDir, readFile } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Guide 1', href: '/docs/guide-1' },
            { title: 'Guide 2', href: '/docs/guide-2' },
          ],
        }),
      },
      {
        path: './docs/guide-1.mdx',
        content: `---
title: Guide 1
description: x
sdk: react
---

## Guide 1`,
      },
      {
        path: './docs/guide-2.mdx',
        content: `---
title: Guide 2
description: x
sdk: react
---

## Guide 2`,
      },
      {
        path: './docs/guide-2.nextjs.mdx',
        content: `---
title: Guide 2
description: x
sdk: nextjs
---

[Link](/docs/guide-1)
`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react', 'nextjs'],
      }),
    )

    expect(output).toBe('')

    expect(await readFile('./dist/nextjs/guide-2.mdx')).toBe(`---
title: Guide 2
description: x
sdk: react, nextjs
sdkScoped: "true"
canonical: /docs/:sdk:/guide-2
availableSdks: react,nextjs
notAvailableSdks: ""
activeSdk: nextjs
sourceFile: /docs/guide-2.nextjs.mdx
---

<SDKLink href="/docs/guide-1" sdks={["react"]}>Link</SDKLink>
`)
  })

  test('Should convert links to multi-SDK documents even when target SDK is supported', async () => {
    const { tempDir, readFile } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Guide 1', href: '/docs/guide-1' },
            { title: 'Guide 2', href: '/docs/guide-2' },
          ],
        }),
      },
      {
        path: './docs/guide-1.mdx',
        content: `---
title: Guide 1 for React
description: x
sdk: react
---

## Guide 1 for React

[\`<Guide 2>\`](/docs/guide-2)
`,
      },
      {
        path: './docs/guide-1.nextjs.mdx',
        content: `---
title: Guide 1 for Nextjs
description: x
sdk: nextjs
---
## Guide 1 for Nextjs
`,
      },
      {
        path: './docs/guide-2.mdx',
        content: `---
title: '<Guide 2>'
description: x
sdk: react, nextjs
---

## Guide 2 Component
`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react', 'nextjs'],
      }),
    )

    expect(output).toBe('')

    // When viewing the React version of the guide-1
    const reactGuide1 = await readFile('./dist/react/guide-1.mdx')

    // This should fail because the current logic doesn't convert the link
    // since all SDKs of the component (react, nextjs, astro, vue, nuxt)
    // are supported by the guide-1 document (which has all those SDK variants)
    // But it SHOULD be converted to show users which SDKs the component supports
    expect(reactGuide1).toContain(
      `<SDKLink href="/docs/:sdk:/guide-2" sdks={["react","nextjs"]} code={true}>\\<Guide 2></SDKLink>`,
    )
  })

  test('Should prevent doc links not starting with a slash', async () => {
    const title = 'Docs link missing starting slash'
    const href = '/docs/missing-starting-slash'
    const badDocLink = 'docs/link-to-something'
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title, href }],
        }),
      },
      {
        path: `.${href}.mdx`,
        content: `---
title: ${title}
description: Page description
---

[Doc Link](${badDocLink})`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    expect(output).toContain(`Doc link must start with a slash (/docs/...). Fix url: ${badDocLink}`)
  })
})

describe('Path and File Handling', () => {
  test('should ignore paths specified in ignorePaths during processing', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Core Guide', href: '/docs/core-guide' },
            { title: 'Scoped Guide', href: '/docs/scoped-guide' },
          ],
        }),
      },
      {
        path: './docs/_partials/ignored-partial.mdx',
        content: `[Ignored Guide](/docs/ignored/ignored-guide)`,
      },
      {
        path: './docs/core-guide.mdx',
        content: `---
title: Core Guide
description: Not sdk specific guide
---

<Include src="_partials/ignored-partial" />
[Ignored Guide](/docs/ignored/ignored-guide)`,
      },
      {
        path: './docs/scoped-guide.mdx',
        content: `---
title: Scoped Guide
description: guide specific to react
sdk: react
---

[Ignored Guide](/docs/ignored/ignored-guide)`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
        ignorePaths: ['/docs/ignored'],
      }),
    )

    expect(output).toBe('')
  })

  test('should detect file path conflicts when a core doc path matches an SDK path', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'React Doc', href: '/docs/react/conflict' }],
        }),
      },
      {
        path: './docs/react/conflict.mdx',
        content: `---
title: React Doc
---

# This will cause a conflict because it's in a path that starts with "react"`,
      },
    ])

    // This should throw an error because the file path starts with an SDK name
    const promise = build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    await expect(promise).rejects.toThrow(
      'Doc "/docs/react/conflict" is attempting to write out a doc to react/conflict.mdx but the first part of the path is a valid SDK, this causes a file path conflict.',
    )
  })

  test('should remove .mdx suffix from links in standard pages', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Target Page', href: '/docs/target-page' },
            { title: 'Standard Page', href: '/docs/standard-page' },
          ],
        }),
      },
      {
        path: './docs/target-page.mdx',
        content: `---
title: Target Page
---

# Target Page Content`,
      },
      {
        path: './docs/standard-page.mdx',
        content: `---
title: Standard Page
---

# Standard Page

[Link to Target with .mdx](/docs/target-page.mdx)
[Link to Target without .mdx](/docs/target-page)
[Link to Target with hash](/docs/target-page#target-page-content)
[Link to Target with hash and .mdx](/docs/target-page.mdx#target-page-content)`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    // links should be processed to remove .mdx
    const standardPageContent = await readFile(pathJoin('./dist/standard-page.mdx'))
    expect(standardPageContent).toContain('[Link to Target with .mdx](/docs/target-page)')
    expect(standardPageContent).toContain('[Link to Target without .mdx](/docs/target-page)')
    expect(standardPageContent).toContain('[Link to Target with hash](/docs/target-page#target-page-content)')
    expect(standardPageContent).toContain('[Link to Target with hash and .mdx](/docs/target-page#target-page-content)')
    expect(standardPageContent).not.toContain('/docs/target-page.mdx')
  })

  test('should remove .mdx suffix from links in pages with partials', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Target Page', href: '/docs/target-page' },
            { title: 'Partials Page', href: '/docs/partials-page' },
          ],
        }),
      },
      {
        path: './docs/target-page.mdx',
        content: `---
title: Target Page
---

# Target Page Content`,
      },
      {
        path: './docs/_partials/links.mdx',
        content: `[Link to Target with .mdx](/docs/target-page.mdx)
[Link to Target without .mdx](/docs/target-page)
[Link to Target with hash](/docs/target-page#target-page-content)
[Link to Target with hash and .mdx](/docs/target-page.mdx#target-page-content)`,
      },
      {
        path: './docs/partials-page.mdx',
        content: `---
title: Partials Page
---

<Include src="_partials/links" />`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    // Partials should be processed to remove .mdx
    const partialsPageContent = await readFile(pathJoin('./dist/partials-page.mdx'))
    expect(partialsPageContent).toContain('[Link to Target with .mdx](/docs/target-page)')
    expect(partialsPageContent).toContain('[Link to Target without .mdx](/docs/target-page)')
    expect(partialsPageContent).toContain('[Link to Target with hash](/docs/target-page#target-page-content)')
    expect(partialsPageContent).toContain('[Link to Target with hash and .mdx](/docs/target-page#target-page-content)')
    expect(partialsPageContent).not.toContain('/docs/target-page.mdx')
  })

  test('should remove .mdx suffix from links in scoped pages', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Target Page', href: '/docs/target-page' },
            { title: 'Scoped Page', href: '/docs/scoped-page' },
          ],
        }),
      },
      {
        path: './docs/target-page.mdx',
        content: `---
title: Target Page
---

# Target Page Content`,
      },
      {
        path: './docs/_partials/links.mdx',
        content: `[Link to Target with .mdx](/docs/target-page.mdx)
[Link to Target without .mdx](/docs/target-page)
[Link to Target with hash](/docs/target-page#target-page-content)
[Link to Target with hash and .mdx](/docs/target-page.mdx#target-page-content)`,
      },
      {
        path: './docs/scoped-page.mdx',
        content: `---
title: Scoped Page
sdk: expo
---

<Include src="_partials/links" />`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['expo'],
      }),
    )

    // Scoped page should be processed to remove .mdx
    const scopedPageContent = await readFile(pathJoin('./dist/scoped-page.mdx'))
    expect(scopedPageContent).toContain('[Link to Target with .mdx](/docs/target-page)')
    expect(scopedPageContent).toContain('[Link to Target without .mdx](/docs/target-page)')
    expect(scopedPageContent).toContain('[Link to Target with hash](/docs/target-page#target-page-content)')
    expect(scopedPageContent).toContain('[Link to Target with hash and .mdx](/docs/target-page#target-page-content)')
    expect(scopedPageContent).not.toContain('/docs/target-page.mdx')
  })
})

describe('Edge Cases', () => {
  test('should report errors for malformed frontmatter', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Malformed Frontmatter', href: '/docs/malformed-frontmatter' }],
        }),
      },
      {
        path: './docs/malformed-frontmatter.mdx',
        content: `---
title: Malformed Frontmatter
description: \`This frontmatter has an unbalanced quote
---

# Content with malformed frontmatter`,
      },
    ])

    // This should throw a parsing error
    const promise = build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    await expect(promise).rejects.toThrow('Plain value cannot start with reserved character')
  })

  test('should require and validate mandatory frontmatter fields', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Missing Title', href: '/docs/missing-title' }],
        }),
      },
      {
        path: './docs/missing-title.mdx',
        content: `---
description: This frontmatter is missing the required title field
---

# Content with missing title in frontmatter`,
      },
    ])

    // This should throw an error about missing title
    const promise = build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    await expect(promise).rejects.toThrow('Frontmatter must have a "title" property')
  })

  test('should fail on special characters in paths', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Space in url', href: '/docs/space in url' }],
        }),
      },
      {
        path: './docs/space in url.mdx',
        content: `---\ntitle: Space in url\n---`,
      },
    ])

    const promise = build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    await expect(promise).rejects.toThrow(
      'Href "/docs/space in url" contains characters that will be encoded by the browser, please remove them',
    )
  })
})

describe('Error Reporting', () => {
  test('should produce clear and informative error messages for validation failures', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Validation Error', href: '/docs/validation-error' }],
        }),
      },
      {
        path: './docs/validation-error.mdx',
        content: `---
title: Validation Error
sdk: react, invalid-sdk
---

# Validation Error Page

This page has an invalid SDK in frontmatter.`,
      },
    ])

    // This should throw an error with specific message about invalid SDK
    const promise = build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    await expect(promise).rejects.toThrow('Invalid SDK ["invalid-sdk"], the valid SDKs are ["react"]')
  })

  test('should handle errors when a referenced document exists but is invalid', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Valid Document', href: '/docs/valid-document' },
            { title: 'Invalid Reference', href: '/docs/invalid-reference' },
          ],
        }),
      },
      {
        path: './docs/valid-document.mdx',
        content: `---
title: Valid Document
---

# Valid Document

[Link to Invalid Reference](/docs/invalid-reference#non-existent-header)`,
      },
      {
        path: './docs/invalid-reference.mdx',
        content: `---
title: Invalid Reference
---

# Invalid Reference

This document doesn't have the referenced header.`,
      },
    ])

    // Should complete with warnings
    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    // Should report warning about missing hash
    expect(output).toContain('warning Hash "non-existent-header" not found in /docs/invalid-reference')
  })

  test('should complete build workflow when errors are present in some files', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Valid Document', href: '/docs/valid-document' },
            { title: 'Document with Warnings', href: '/docs/document-with-warnings' },
          ],
        }),
      },
      {
        path: './docs/valid-document.mdx',
        content: `---
title: Valid Document
---

# Valid Document

This is a completely valid document.`,
      },
      {
        path: './docs/document-with-warnings.mdx',
        content: `---
title: Document with Warnings
---

# Document with Warnings

[Broken Link](/docs/non-existent-document)

<If sdk="invalid-sdk">
  This content has an invalid SDK.
</If>`,
      },
    ])

    // Should complete with warnings
    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    // Check that the build completed and valid files were created
    expect(await fileExists(pathJoin('./dist/valid-document.mdx'))).toBe(true)
    expect(await fileExists(pathJoin('./dist/document-with-warnings.mdx'))).toBe(true)

    // Check that warnings were reported
    expect(output).toContain(
      `warning Matching file not found for path: /docs/non-existent-document. Expected file to exist at /docs/non-existent-document.mdx`,
    )
    expect(output).toContain('warning sdk "invalid-sdk" in <If /> is not a valid SDK')
  })
})

describe('Cache Handling', () => {
  test('should update cached files when their content changes', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Cached Doc', href: '/docs/cached-doc' }],
        }),
      },
      {
        path: './docs/cached-doc.mdx',
        content: `---
title: Original Title
---

# Original Content`,
      },
    ])

    // Create store to maintain cache across builds
    const store = createBlankStore(true)
    const config = await createConfig({
      ...baseConfig,
      basePath: tempDir,
      validSdks: ['react'],
    })
    const invalidate = invalidateFile(store, config)

    // First build
    await build(config, store)

    // Check initial content
    const initialContent = await readFile(pathJoin('./dist/cached-doc.mdx'))
    expect(initialContent).toContain('Original Title')
    expect(initialContent).toContain('Original Content')

    // Update file content
    await fs.writeFile(
      pathJoin('./docs/cached-doc.mdx'),
      `---
title: Updated Title
---

# Updated Content`,
      'utf-8',
    )

    invalidate(pathJoin('./docs/cached-doc.mdx'))

    // Second build with same store (should detect changes)
    await build(config, store)

    // Check updated content
    const updatedContent = await readFile(pathJoin('./dist/cached-doc.mdx'))

    expect(updatedContent).toContain('Updated Title')
    expect(updatedContent).toContain('Updated Content')
  })

  test('should invalidate linked pages when the markdown changes', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Cached Doc', href: '/docs/cached-doc' },
            { title: 'Linked Doc', href: '/docs/linked-doc' },
          ],
        }),
      },
      {
        path: './docs/cached-doc.mdx',
        content: `---
title: Original Title
---

[Link to Linked Doc](/docs/linked-doc)`,
      },
      {
        path: './docs/linked-doc.mdx',
        content: `---
title: Linked Doc
sdk: react, nextjs
---

# Linked Doc`,
      },
    ])

    // Create store to maintain cache across builds
    const store = createBlankStore(true)
    const config = await createConfig({
      ...baseConfig,
      basePath: tempDir,
      validSdks: ['react', 'nextjs', 'astro'],
    })
    const invalidate = invalidateFile(store, config)

    // First build
    await build(config, store)

    expect(await readFile(pathJoin('./dist/cached-doc.mdx'))).toContain(
      '<SDKLink href="/docs/:sdk:/linked-doc" sdks={["react","nextjs"]}>Link to Linked Doc</SDKLink>',
    )

    // Update file content
    await fs.writeFile(
      pathJoin('./docs/linked-doc.mdx'),
      `---
title: Linked Doc
sdk: react, nextjs, astro
---

# Linked Doc`,
      'utf-8',
    )

    invalidate(pathJoin('./docs/linked-doc.mdx'))

    // Second build with same store (should detect changes)
    await build(config, store)

    // Check updated content
    expect(await readFile(pathJoin('./dist/cached-doc.mdx'))).toContain(
      '<SDKLink href="/docs/:sdk:/linked-doc" sdks={["react","nextjs","astro"]}>Link to Linked Doc</SDKLink>',
    )
  })

  test('should invalidate linked pages when the partial changes', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Cached Doc', href: '/docs/cached-doc' },
            { title: 'Linked Doc', href: '/docs/linked-doc' },
          ],
        }),
      },
      {
        path: './docs/_partials/partial.mdx',
        content: `[Link to Linked Doc](/docs/linked-doc)`,
      },
      {
        path: './docs/cached-doc.mdx',
        content: `---
title: Original Title
---

<Include src="_partials/partial" />`,
      },
      {
        path: './docs/linked-doc.mdx',
        content: `---
title: Linked Doc
sdk: react, nextjs
---

# Linked Doc`,
      },
    ])

    // Create store to maintain cache across builds
    const store = createBlankStore(true)
    const config = await createConfig({
      ...baseConfig,
      basePath: tempDir,
      validSdks: ['react', 'nextjs', 'astro'],
    })
    const invalidate = invalidateFile(store, config)

    // First build
    await build(config, store)

    expect(await readFile(pathJoin('./dist/cached-doc.mdx'))).toContain(
      '<SDKLink href="/docs/:sdk:/linked-doc" sdks={["react","nextjs"]}>Link to Linked Doc</SDKLink>',
    )

    // Update file content
    await fs.writeFile(
      pathJoin('./docs/linked-doc.mdx'),
      `---
title: Linked Doc
sdk: react, nextjs, astro
---

# Linked Doc`,
      'utf-8',
    )

    invalidate(pathJoin('./docs/linked-doc.mdx'))

    // Second build with same store (should detect changes)
    await build(config, store)

    // Check updated content
    expect(await readFile(pathJoin('./dist/cached-doc.mdx'))).toContain(
      '<SDKLink href="/docs/:sdk:/linked-doc" sdks={["react","nextjs","astro"]}>Link to Linked Doc</SDKLink>',
    )
  })

  test('should invalidate linked pages when the typedoc changes', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Cached Doc', href: '/docs/cached-doc' },
            { title: 'Linked Doc', href: '/docs/linked-doc' },
          ],
        }),
      },
      {
        path: './typedoc/component.mdx',
        content: `[Link to Linked Doc](/docs/linked-doc)`,
      },
      {
        path: './docs/cached-doc.mdx',
        content: `---
title: Original Title
---

<Typedoc src="component" />`,
      },
      {
        path: './docs/linked-doc.mdx',
        content: `---
title: Linked Doc
sdk: react, nextjs
---

# Linked Doc`,
      },
    ])

    // Create store to maintain cache across builds
    const store = createBlankStore(true)
    const config = await createConfig({
      ...baseConfig,
      basePath: tempDir,
      validSdks: ['react', 'nextjs', 'astro'],
    })
    const invalidate = invalidateFile(store, config)

    // First build
    await build(config, store)

    expect(await readFile(pathJoin('./dist/cached-doc.mdx'))).toContain(
      '<SDKLink href="/docs/:sdk:/linked-doc" sdks={["react","nextjs"]}>Link to Linked Doc</SDKLink>',
    )

    // Update file content
    await fs.writeFile(
      pathJoin('./docs/linked-doc.mdx'),
      `---
title: Linked Doc
sdk: react, nextjs, astro
---

# Linked Doc`,
      'utf-8',
    )

    invalidate(pathJoin('./docs/linked-doc.mdx'))

    // Second build with same store (should detect changes)
    await build(config, store)

    // Check updated content
    expect(await readFile(pathJoin('./dist/cached-doc.mdx'))).toContain(
      '<SDKLink href="/docs/:sdk:/linked-doc" sdks={["react","nextjs","astro"]}>Link to Linked Doc</SDKLink>',
    )
  })

  test('should update doc content when the partial changes in a sdk scoped doc', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Cached Doc', href: '/docs/cached-doc' }],
        }),
      },
      {
        path: './docs/_partials/partial.mdx',
        content: `## Original Content`,
      },
      {
        path: './docs/cached-doc.mdx',
        content: `---
title: Original Title
sdk: react
---

<Include src="_partials/partial" />`,
      },
    ])

    // Create store to maintain cache across builds
    const store = createBlankStore(true)
    const config = await createConfig({
      ...baseConfig,
      basePath: tempDir,
      validSdks: ['react'],
    })
    const invalidate = invalidateFile(store, config)

    // First build
    await build(config, store)

    // Check initial content
    const initialContent = await readFile(pathJoin('./dist/cached-doc.mdx'))
    expect(initialContent).toContain('Original Content')

    // Update file content
    await fs.writeFile(pathJoin('./docs/_partials/partial.mdx'), `# Updated Content`)

    invalidate(pathJoin('./docs/_partials/partial.mdx'))

    // Second build with same store (should detect changes)
    await build(config, store)

    // Check updated content
    const updatedContent = await readFile(pathJoin('./dist/cached-doc.mdx'))
    expect(updatedContent).toContain('Updated Content')
  })

  test('should update doc content when a relative partial changes', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Billing Doc', href: '/docs/billing/for-b2c' }],
        }),
      },
      {
        path: './docs/billing/_partials/local-partial.mdx',
        content: `## Original Local Content`,
      },
      {
        path: './docs/billing/for-b2c.mdx',
        content: `---
title: Billing for B2C
sdk: react
---

<Include src="./_partials/local-partial" />`,
      },
    ])

    // Create store to maintain cache across builds
    const store = createBlankStore(true)
    const config = await createConfig({
      ...baseConfig,
      basePath: tempDir,
      validSdks: ['react'],
    })
    const invalidate = invalidateFile(store, config)

    // First build
    await build(config, store)

    // Update file content
    await fs.writeFile(pathJoin('./docs/billing/_partials/local-partial.mdx'), `# Updated Local Content`)

    // Invalidate the relative partial
    invalidate(pathJoin('./docs/billing/_partials/local-partial.mdx'))

    // Second build with same store (should detect changes)
    await build(config, store)

    // Check updated content
    const updatedContent = await readFile(pathJoin('./dist/billing/for-b2c.mdx'))
    expect(updatedContent).toContain('Updated Local Content')
  })

  test('should update guide when a nested relative partial changes', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Guides Test', href: '/docs/guides/test' }],
        }),
      },
      {
        path: './docs/guides/_partials/nested-child.mdx',
        content: `## Original Nested Child Content`,
      },
      {
        path: './docs/guides/_partials/parent-partial.mdx',
        content: `## Parent Partial

<Include src="./nested-child" />

End of parent partial`,
      },
      {
        path: './docs/guides/test.mdx',
        content: `---
title: Test Guide
sdk: react
---

# Test Guide

<Include src="./_partials/parent-partial" />`,
      },
    ])

    // Create store to maintain cache across builds
    const store = createBlankStore(true)
    const config = await createConfig({
      ...baseConfig,
      basePath: tempDir,
      validSdks: ['react'],
    })
    const invalidate = invalidateFile(store, config)

    // First build
    await build(config, store)

    // Update the nested child partial
    await fs.writeFile(pathJoin('./docs/guides/_partials/nested-child.mdx'), `## Updated Nested Child Content`)

    // Invalidate the nested child partial
    invalidate(pathJoin('./docs/guides/_partials/nested-child.mdx'))

    // Second build with same store
    // The guide (test.mdx) IS tracked in dirtyDocMap as depending on parent-partial.mdx
    // (via markDirty in checkPartials), so invalidating the parent will automatically
    // invalidate the guide, ensuring the changes propagate all the way through
    await build(config, store)

    // Check updated content - should contain the updated nested child content
    const updatedContent = await readFile(pathJoin('./dist/guides/test.mdx'))
    expect(updatedContent).toContain('## Parent Partial')
    expect(updatedContent).toContain('## Updated Nested Child Content')
    expect(updatedContent).toContain('End of parent partial')
    expect(updatedContent).not.toContain('Original Nested Child Content')
  })

  test('should cache shared nested partial when included by multiple parent partials', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Page A', href: '/docs/page-a' },
            { title: 'Page B', href: '/docs/page-b' },
          ],
        }),
      },
      {
        path: './docs/_partials/shared-nested.mdx',
        content: `## Original Shared Content

This content is shared across multiple parent partials.`,
      },
      {
        path: './docs/_partials/parent-a.mdx',
        content: `## Parent A

<Include src="_partials/shared-nested" />

End of parent A.`,
      },
      {
        path: './docs/_partials/parent-b.mdx',
        content: `## Parent B

<Include src="_partials/shared-nested" />

End of parent B.`,
      },
      {
        path: './docs/page-a.mdx',
        content: `---
title: Page A
---

# Page A

<Include src="_partials/parent-a" />`,
      },
      {
        path: './docs/page-b.mdx',
        content: `---
title: Page B
---

# Page B

<Include src="_partials/parent-b" />`,
      },
    ])

    // Create store to maintain cache across builds
    const store = createBlankStore(true)
    const config = await createConfig({
      ...baseConfig,
      basePath: tempDir,
      validSdks: ['react'],
    })
    const invalidate = invalidateFile(store, config)

    // First build
    await build(config, store)

    // Verify both pages have the shared nested content
    const pageAContent = await readFile(pathJoin('./dist/page-a.mdx'))
    expect(pageAContent).toContain('Original Shared Content')

    const pageBContent = await readFile(pathJoin('./dist/page-b.mdx'))
    expect(pageBContent).toContain('Original Shared Content')

    // Now update the shared nested partial
    await fs.writeFile(
      pathJoin('./docs/_partials/shared-nested.mdx'),
      `## Updated Shared Content

This content has been updated and should propagate to all parent partials.`,
    )

    // Invalidate the shared nested partial
    invalidate(pathJoin('./docs/_partials/shared-nested.mdx'))

    // Second build with same store (should pick up changes)
    await build(config, store)

    // Verify both pages now have the updated content
    const updatedPageAContent = await readFile(pathJoin('./dist/page-a.mdx'))
    expect(updatedPageAContent).toContain('This content has been updated and should propagate to all parent partials')
    expect(updatedPageAContent).not.toContain('Original Shared Content')

    const updatedPageBContent = await readFile(pathJoin('./dist/page-b.mdx'))
    expect(updatedPageBContent).toContain('This content has been updated and should propagate to all parent partials')
    expect(updatedPageBContent).not.toContain('Original Shared Content')
  })

  test('should only read shared nested partial from filesystem once (caching proof)', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Page A', href: '/docs/page-a' },
            { title: 'Page B', href: '/docs/page-b' },
            { title: 'Page C', href: '/docs/page-c' },
          ],
        }),
      },
      {
        path: './docs/_partials/shared-nested.mdx',
        content: `## Shared Nested Partial

This partial should only be read from disk once.`,
      },
      {
        path: './docs/_partials/parent-a.mdx',
        content: `<Include src="_partials/shared-nested" />`,
      },
      {
        path: './docs/_partials/parent-b.mdx',
        content: `<Include src="_partials/shared-nested" />`,
      },
      {
        path: './docs/_partials/parent-c.mdx',
        content: `<Include src="_partials/shared-nested" />`,
      },
      {
        path: './docs/page-a.mdx',
        content: `---
title: Page A
---

<Include src="_partials/parent-a" />`,
      },
      {
        path: './docs/page-b.mdx',
        content: `---
title: Page B
---

<Include src="_partials/parent-b" />`,
      },
      {
        path: './docs/page-c.mdx',
        content: `---
title: Page C
---

<Include src="_partials/parent-c" />`,
      },
    ])

    const store = createBlankStore()
    const config = await createConfig({
      ...baseConfig,
      basePath: tempDir,
      validSdks: ['react'],
    })

    // Spy on the readMarkdownFile function to count file reads
    const readMarkdownFileSpy = vi.spyOn(ioModule, 'readMarkdownFile')

    // Build once
    await build(config, store)

    // Count how many times the shared nested partial was read from disk
    const sharedNestedPath = pathJoin('./docs/_partials/shared-nested.mdx')
    const sharedNestedReads = readMarkdownFileSpy.mock.calls.filter((call) => call[0] === sharedNestedPath).length

    // The shared nested partial should only be read from disk ONCE
    // Even though it's included by 3 different parent partials
    expect(sharedNestedReads).toBe(1)

    // Verify all three pages have the content (functionality check)
    for (const page of ['page-a', 'page-b', 'page-c']) {
      const content = await readFile(pathJoin(`./dist/${page}.mdx`))
      expect(content).toContain('## Shared Nested Partial')
      expect(content).toContain('This partial should only be read from disk once')
    }

    // Cleanup
    readMarkdownFileSpy.mockRestore()
  })

  test('should update doc content when the typedoc changes in a sdk scoped doc', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Cached Doc', href: '/docs/cached-doc' }],
        }),
      },
      {
        path: './typedoc/component.mdx',
        content: `## Original Content`,
      },
      {
        path: './docs/cached-doc.mdx',
        content: `---
title: Original Title
sdk: react
---

<Typedoc src="component" />`,
      },
    ])

    // Create store to maintain cache across builds
    const store = createBlankStore(true)
    const config = await createConfig({
      ...baseConfig,
      basePath: tempDir,
      validSdks: ['react'],
    })
    const invalidate = invalidateFile(store, config)

    // First build
    await build(config, store)

    // Check initial content
    const initialContent = await readFile(pathJoin('./dist/cached-doc.mdx'))
    expect(initialContent).toContain('Original Content')

    // Update file content
    await fs.writeFile(pathJoin('./typedoc/component.mdx'), `# Updated Content`)

    invalidate(pathJoin('./typedoc/component.mdx'))

    // Second build with same store (should detect changes)
    await build(config, store)

    // Check updated content
    const updatedContent = await readFile(pathJoin('./dist/cached-doc.mdx'))
    expect(updatedContent).toContain('Updated Content')
  })

  test('should update doc content when an embedded tooltip changes', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Cached Doc', href: '/docs/cached-doc' }],
        }),
      },
      {
        path: './docs/cached-doc.mdx',
        content: `---
title: Original Title
description: x
---

[Tooltip](!ABC)`,
      },
      {
        path: './docs/_tooltips/ABC.mdx',
        content: `Original tooltip content`,
      },
    ])

    // Create store to maintain cache across builds
    const store = createBlankStore(true)
    const config = await createConfig({
      ...baseConfig,
      basePath: tempDir,
      validSdks: ['react'],
      tooltips: {
        inputPath: '../docs/_tooltips',
        outputPath: './_tooltips',
      },
    })
    const invalidate = invalidateFile(store, config)

    // First build
    await build(config, store)

    // Check initial content
    expect(await readFile(pathJoin('./dist/cached-doc.mdx'))).toContain('Original tooltip content')

    // Update the tooltip content
    await fs.writeFile(pathJoin('./docs/_tooltips/ABC.mdx'), `Updated tooltip content`)

    invalidate(pathJoin('./docs/_tooltips/ABC.mdx'))

    // Second build with same store (should detect changes)
    await build(config, store)

    // Check updated content
    const updatedContent = await readFile(pathJoin('./dist/cached-doc.mdx'))
    expect(updatedContent).toContain('Updated tooltip content')
    expect(updatedContent).not.toContain('Original tooltip content')
  })

  test('should re-collapse a doc when an SDK variant file is deleted', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'API Doc', href: '/docs/api-doc' }],
        }),
      },
      {
        path: './docs/api-doc.mdx',
        content: `---
title: API Documentation
description: x
sdk: nextjs, expo
---

Documentation specific to Next.js and Expo`,
      },
      {
        path: './docs/api-doc.react.mdx',
        content: `---
title: API Documentation for React
description: x
---

Documentation specific to React.js`,
      },
    ])

    // Create store to maintain cache across builds
    const store = createBlankStore(true)
    const config = await createConfig({
      ...baseConfig,
      basePath: tempDir,
      validSdks: ['react', 'nextjs', 'expo'],
    })
    const invalidate = invalidateFile(store, config)

    // First build - the react variant makes the doc available for react too
    await build(config, store)

    expect(await fileExists(pathJoin('./dist/react/api-doc.mdx'))).toBe(true)
    expect(await readFile(pathJoin('./dist/nextjs/api-doc.mdx'))).toContain('availableSdks: nextjs,expo,react\n')

    // Delete the react variant
    await fs.rm(pathJoin('./docs/api-doc.react.mdx'))

    invalidate(pathJoin('./docs/api-doc.react.mdx'))

    // Second build with same store (should re-collapse the doc back to nextjs/expo)
    await build(config, store)

    expect(await fileExists(pathJoin('./dist/react/api-doc.mdx'))).toBe(false)
    expect(await readFile(pathJoin('./dist/nextjs/api-doc.mdx'))).toContain('availableSdks: nextjs,expo\n')
  })

  test('should expand a doc when a new SDK variant file is added', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'API Doc', href: '/docs/api-doc' }],
        }),
      },
      {
        path: './docs/api-doc.mdx',
        content: `---
title: API Documentation
description: x
sdk: nextjs, expo
---

Documentation specific to Next.js and Expo`,
      },
    ])

    // Create store to maintain cache across builds
    const store = createBlankStore(true)
    const config = await createConfig({
      ...baseConfig,
      basePath: tempDir,
      validSdks: ['react', 'nextjs', 'expo'],
    })
    const invalidate = invalidateFile(store, config)

    // First build - no react variant yet
    await build(config, store)

    expect(await fileExists(pathJoin('./dist/react/api-doc.mdx'))).toBe(false)
    expect(await readFile(pathJoin('./dist/nextjs/api-doc.mdx'))).toContain('availableSdks: nextjs,expo\n')

    // Add a new react variant
    await fs.writeFile(
      pathJoin('./docs/api-doc.react.mdx'),
      `---
title: API Documentation for React
description: x
---

Documentation specific to React.js`,
    )

    invalidate(pathJoin('./docs/api-doc.react.mdx'))

    // Second build with same store (should expand the doc to include react)
    await build(config, store)

    expect(await fileExists(pathJoin('./dist/react/api-doc.mdx'))).toBe(true)
    expect(await readFile(pathJoin('./dist/react/api-doc.mdx'))).toContain('Documentation specific to React.js')
    expect(await readFile(pathJoin('./dist/nextjs/api-doc.mdx'))).toContain('availableSdks: nextjs,expo,react\n')
  })

  test('should reflect manifest changes on rebuild with the same store', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'sectioned',
          navigation: [{ title: 'Section', topNav: true, items: [{ title: 'Doc A', href: '/docs/doc-a' }] }],
        }),
      },
      {
        path: './docs/doc-a.mdx',
        content: `---
title: Doc A
description: x
---

# Doc A`,
      },
      {
        path: './docs/doc-b.mdx',
        content: `---
title: Doc B
description: x
---

# Doc B`,
      },
    ])

    // Create store to maintain cache across builds
    const store = createBlankStore(true)
    const config = await createConfig({
      ...baseConfig,
      basePath: tempDir,
      validSdks: ['react'],
    })
    const invalidate = invalidateFile(store, config)

    // First build - doc-b exists on disk but isn't in the manifest yet
    await build(config, store)

    const firstManifest = await readFile(pathJoin('./dist/manifest.json'))
    expect(firstManifest).toContain('/docs/doc-a')
    expect(firstManifest).not.toContain('/docs/doc-b')

    // Add doc-b to the manifest
    await fs.writeFile(
      pathJoin('./docs/manifest.json'),
      JSON.stringify({
        navigationType: 'sectioned',
        navigation: [
          {
            title: 'Section',
            topNav: true,
            items: [
              { title: 'Doc A', href: '/docs/doc-a' },
              { title: 'Doc B', href: '/docs/doc-b' },
            ],
          },
        ],
      }),
    )

    invalidate(pathJoin('./docs/manifest.json'))

    // Second build with same store (should reflect the updated manifest)
    await build(config, store)

    const secondManifest = await readFile(pathJoin('./dist/manifest.json'))
    expect(secondManifest).toContain('/docs/doc-a')
    expect(secondManifest).toContain('/docs/doc-b')
  })
})

describe('Configuration Options', () => {
  describe('ignoreWarnings', () => {
    test('Should ignore certain warnings for a file when set', async () => {
      const { tempDir, pathJoin } = await createTempFiles([
        {
          path: './docs/manifest.json',
          content: JSON.stringify({
            navigationType: 'flat',
            navigation: [],
          }),
        },
        {
          path: './docs/index.mdx',
          content: `---
title: Index
description: This page has a description
---

## Page exists but not in manifest`,
        },
      ])

      const output = await build(
        await createConfig({
          ...baseConfig,
          basePath: tempDir,
          validSdks: ['react'],
          ignoreWarnings: {
            docs: {
              'index.mdx': ['doc-not-in-manifest'],
              'missing.mdx': ['doc-not-in-manifest'],
            },
            partials: {},
            typedoc: {},
            tooltips: {},
          },
        }),
      )

      expect(output).not.toContain(
        'This doc is not in the manifest.json, but will still be publicly accessible and other docs can link to it',
      )
      expect(output).toBe('')
      expect(JSON.parse(await readFile(pathJoin('./dist/manifest.json')))).toEqual({
        flags: {},
        docsNotInManifest: ['/docs'],
        navigation: { default: { type: 'flat', items: [] } },
      })
    })

    test('Should not record a stale ignore entry for a page that is in the manifest', async () => {
      const { tempDir, pathJoin } = await createTempFiles([
        {
          path: './docs/manifest.json',
          content: JSON.stringify({
            navigationType: 'flat',
            navigation: [{ title: 'Simple Test', href: '/docs/simple-test' }],
          }),
        },
        {
          path: './docs/simple-test.mdx',
          content: `---
title: Simple Test
description: This page has a description
---

## Page is in the manifest`,
        },
      ])

      const output = await build(
        await createConfig({
          ...baseConfig,
          basePath: tempDir,
          validSdks: ['react'],
          ignoreWarnings: {
            docs: {
              // Stale entry: simple-test.mdx is now in the manifest, so this should be a no-op and
              // must not surface as an intentional omission (otherwise a real future regression on
              // the page would be silently suppressed at runtime).
              'simple-test.mdx': ['doc-not-in-manifest'],
            },
            partials: {},
            typedoc: {},
            tooltips: {},
          },
        }),
      )

      expect(output).toBe('')
      const manifest = JSON.parse(await readFile(pathJoin('./dist/manifest.json')))
      expect(manifest.docsNotInManifest).toBeUndefined()
    })

    test('Should ignore multiple warnings for a single file', async () => {
      const { tempDir } = await createTempFiles([
        {
          path: './docs/manifest.json',
          content: JSON.stringify({
            navigationType: 'flat',
            navigation: [],
          }),
        },
        {
          path: './docs/problem-file.mdx',
          content: `---
title: Problem File
description: This page has a description
---

## Test Page

[Missing Link](/docs/non-existent)

<If sdk="invalid-sdk">
  This uses an invalid SDK
</If>
`,
        },
      ])

      const output = await build(
        await createConfig({
          ...baseConfig,
          basePath: tempDir,
          validSdks: ['react'],
          ignoreWarnings: {
            docs: {
              'problem-file.mdx': ['doc-not-in-manifest', 'link-doc-not-found', 'invalid-sdk-in-if'],
            },
            partials: {},
            typedoc: {},
            tooltips: {},
          },
        }),
      )

      expect(output).not.toContain('This doc is not in the manifest.json')
      expect(output).not.toContain('Doc /docs/non-existent not found')
      expect(output).not.toContain('sdk "invalid-sdk" in <If /> is not a valid SDK')
      expect(output).toBe('')
    })

    test('Should ignore the same warning for multiple files', async () => {
      const { tempDir } = await createTempFiles([
        {
          path: './docs/manifest.json',
          content: JSON.stringify({
            navigationType: 'flat',
            navigation: [],
          }),
        },
        {
          path: './docs/file1.mdx',
          content: `---
title: File 1
description: This page has a description
---

[Missing Link](/docs/non-existent)`,
        },
        {
          path: './docs/file2.mdx',
          content: `---
title: File 2
description: This page has a description
---

[Another Missing Link](/docs/another-non-existent)`,
        },
      ])

      // Should complete without the ignored warnings
      const output = await build(
        await createConfig({
          ...baseConfig,
          basePath: tempDir,
          validSdks: ['react'],
          ignoreWarnings: {
            docs: {
              'file1.mdx': ['doc-not-in-manifest', 'link-doc-not-found'],
              'file2.mdx': ['doc-not-in-manifest', 'link-doc-not-found'],
            },
            partials: {},
            typedoc: {},
            tooltips: {},
          },
        }),
      )

      // Check that warnings are suppressed for both files
      expect(output).not.toContain('Doc /docs/non-existent not found')
      expect(output).not.toContain('Doc /docs/another-non-existent not found')
      expect(output).toBe('')
    })

    test('Should only ignore specified warnings, leaving others intact', async () => {
      const { tempDir } = await createTempFiles([
        {
          path: './docs/manifest.json',
          content: JSON.stringify({
            navigationType: 'flat',
            navigation: [
              {
                title: 'Partial Ignore',
                href: '/docs/partial-ignore',
              },
            ],
          }),
        },
        {
          path: './docs/partial-ignore.mdx',
          content: `---
title: Partial Ignore
description: This page has a description
---

[Missing Link](/docs/non-existent)

<If sdk="invalid-sdk">
  This uses an invalid SDK
</If>
`,
        },
      ])

      // Only ignore the link warning, but leave SDK warning
      const output = await build(
        await createConfig({
          ...baseConfig,
          basePath: tempDir,
          validSdks: ['react'],
          ignoreWarnings: {
            docs: {
              'partial-ignore.mdx': ['link-doc-not-found'],
            },
            partials: {},
            typedoc: {},
            tooltips: {},
          },
        }),
      )

      expect(output).not.toContain(
        'This doc is not in the manifest.json, but will still be publicly accessible and other docs can link to it',
      )

      // Link warning should be suppressed
      expect(output).not.toContain('Doc /docs/non-existent not found')

      // But SDK warning should still appear
      expect(output).toContain('sdk "invalid-sdk" in <If /> is not a valid SDK')
    })

    test('Should handle ignoring warnings for component attribute validation', async () => {
      const { tempDir } = await createTempFiles([
        {
          path: './docs/manifest.json',
          content: JSON.stringify({
            navigationType: 'flat',
            navigation: [],
          }),
        },
        {
          path: './docs/component-issues.mdx',
          content: `---
title: Component Issues
description: This page has a description
---

<Include />
<Include src="wrong-path" />
`,
        },
      ])

      // Ignore component attribute warnings
      const output = await build(
        await createConfig({
          ...baseConfig,
          basePath: tempDir,
          validSdks: ['react'],
          ignoreWarnings: {
            docs: {
              'component-issues.mdx': [
                'doc-not-in-manifest',
                'component-missing-attribute',
                'include-src-not-partials',
              ],
            },
            partials: {},
            typedoc: {},
            tooltips: {},
          },
        }),
      )

      // Component warnings should be suppressed
      expect(output).not.toContain('<Include /> component has no "src" attribute')
      expect(output).not.toContain('<Include /> prop "src" must start with "_partials/"')
      expect(output).toBe('')
    })

    test('Should ignore frontmatter description warning', async () => {
      const { tempDir } = await createTempFiles([
        {
          path: './docs/manifest.json',
          content: JSON.stringify({
            navigationType: 'flat',
            navigation: [{ title: 'Missing Description', href: '/docs/missing-description' }],
          }),
        },
        {
          path: './docs/missing-description.mdx',
          content: `---
title: Missing Description
---

## This page is missing a description
`,
        },
      ])

      const output = await build(
        await createConfig({
          ...baseConfig,
          basePath: tempDir,
          validSdks: ['react'],
          ignoreWarnings: {
            docs: {
              'missing-description.mdx': ['frontmatter-missing-description'],
            },
            partials: {},
            typedoc: {},
            tooltips: {},
          },
        }),
      )

      expect(output).not.toContain('Frontmatter should have a "description" property')
      expect(output).toBe('')
    })

    test('Should ignore link hash warnings', async () => {
      const { tempDir } = await createTempFiles([
        {
          path: './docs/manifest.json',
          content: JSON.stringify({
            navigationType: 'flat',
            navigation: [
              { title: 'Source Page', href: '/docs/source-page' },
              { title: 'Target Page', href: '/docs/target-page' },
            ],
          }),
        },
        {
          path: './docs/source-page.mdx',
          content: `---
title: Source Page
description: A page with links to another page
---

[Link with invalid hash](/docs/target-page#non-existent-section)
`,
        },
        {
          path: './docs/target-page.mdx',
          content: `---
title: Target Page
description: The page being linked to
---

## Target Page
`,
        },
      ])

      // Ignore hash warnings
      const output = await build(
        await createConfig({
          ...baseConfig,
          basePath: tempDir,
          validSdks: ['react'],
          ignoreWarnings: {
            docs: {
              'source-page.mdx': ['link-hash-not-found'],
            },
            partials: {},
            typedoc: {},
            tooltips: {},
          },
        }),
      )

      // Hash warning should be suppressed
      expect(output).not.toContain('Hash "non-existent-section" not found in /docs/target-page')
      expect(output).toBe('')
    })

    test('Should allow non-fatal errors to be ignored for specific paths', async () => {
      const { tempDir } = await createTempFiles([
        {
          path: './docs/manifest.json',
          content: JSON.stringify({
            navigationType: 'flat',
            navigation: [{ title: 'Listed Doc', href: '/docs/listed-doc' }],
          }),
        },
        {
          path: './docs/listed-doc.mdx',
          content: `---
title: Listed Doc
description: This page has a description
---

## Listed Document
`,
        },
        {
          path: './docs/orphan.mdx',
          content: `---
title: Orphan
description: This page has a description
---

## Orphan Document
`,
        },
      ])

      const output = await build(
        await createConfig({
          ...baseConfig,
          basePath: tempDir,
          validSdks: ['react', 'expo'],
          ignoreWarnings: {
            docs: {
              'orphan.mdx': ['doc-not-in-manifest'],
            },
            partials: {},
            typedoc: {},
            tooltips: {},
          },
        }),
      )

      expect(output).not.toContain('orphan')
    })

    test('Should respect ignoreWarnings in partials validation', async () => {
      const { tempDir } = await createTempFiles([
        {
          path: './docs/manifest.json',
          content: JSON.stringify({
            navigationType: 'flat',
            navigation: [{ title: 'Test Page', href: '/docs/test-page' }],
          }),
        },
        {
          path: './docs/_partials/test-partial.mdx',
          content: `[Missing Link](/docs/non-existent)`,
        },
        {
          path: './docs/test-page.mdx',
          content: `---
title: Test Page
description: Test page with partial
---

<Include src="_partials/test-partial" />

## Test Page`,
        },
      ])

      // Ignore link warnings in partials
      const output = await build(
        await createConfig({
          ...baseConfig,
          basePath: tempDir,
          validSdks: ['react'],
          ignoreWarnings: {
            partials: {
              '_partials/test-partial.mdx': ['link-doc-not-found'],
            },
            docs: {},
            typedoc: {},
            tooltips: {},
          },
        }),
      )

      // Link warning in partial should be suppressed
      expect(output).not.toContain('Doc /docs/non-existent not found')
      expect(output).toBe('')
    })
  })
})

describe('Typedoc Validation', () => {
  test('should validate typedoc component with valid src', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'API Doc', href: '/docs/api-doc' }],
        }),
      },
      {
        path: './docs/api-doc.mdx',
        content: `---
title: API Documentation
description: Generated API docs
---

## API Documentation

<Typedoc src="api/client" />
`,
      },
      {
        path: './typedoc/api/client.mdx',
        content: `## Client API

\`\`\`typescript
interface Client {
  signIn(): Promise<void>;
  signOut(): Promise<void>;
}
\`\`\`
`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    // Should succeed without warnings
    expect(output).toBe('')
  })

  test("validates {{ target: '_blank' }} link annotations in typedoc content", async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'API Doc', href: '/docs/api-doc' }],
        }),
      },
      {
        path: './docs/api-doc.mdx',
        content: `---
title: API Documentation
description: Generated API docs
---

## API Documentation

<Typedoc src="api/client" />
`,
      },
      {
        path: './typedoc/api/client.mdx',
        content: `## Client API

An internal link must not force a new tab: [API Doc](/docs/api-doc){{ target: '_blank' }}.

An API reference link must open in a new tab: [Backend API](/docs/reference/backend-api).

This one is correct: [Frontend API](/docs/reference/frontend-api){{ target: '_blank' }}.
`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    // Generated typedoc content is held to the same three rules as authored content.
    expect(output).toContain(`Internal link "API Doc" (/docs/api-doc) has an explicit {{ target: '_blank' }}`)
    expect(output).toContain(
      `API reference link "Backend API" (/docs/reference/backend-api) is missing {{ target: '_blank' }}`,
    )
    expect(output).not.toContain(`"Frontend API"`)
    // These are hard errors, not warnings.
    expect(output).not.toContain(`warning Internal link`)
    expect(output).not.toContain(`warning API reference link`)
  })

  test('should warn when typedoc src does not exist', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'API Doc', href: '/docs/api-doc' }],
        }),
      },
      {
        path: './docs/api-doc.mdx',
        content: `---
title: API Documentation
description: Generated API docs
---

# API Documentation

<Typedoc src="api/non-existent" />
`,
      },
      {
        path: './typedoc/api/client.mdx',
        content: `## Client API

\`\`\`typescript
interface Client {
  signIn(): Promise<void>;
  signOut(): Promise<void>;
}
\`\`\`
`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    // Should warn about non-existent typedoc
    expect(output).toContain('warning Typedoc api/non-existent.mdx not found')
  })

  test('should fail when typedoc folder does not exist', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'API Doc', href: '/docs/api-doc' }],
        }),
      },
      {
        path: './docs/api-doc.mdx',
        content: `---
title: API Documentation
description: Generated API docs
---

# API Documentation

<Typedoc src="api/client" />
`,
      },
      // Intentionally NOT creating the typedoc folder
    ])

    // Create a config with a non-existent typedoc path
    const configWithMissingFolder = await createConfig({
      ...baseConfig,
      basePath: tempDir,
      typedocPath: '../non-existent-typedoc-folder',
      validSdks: ['react'],
    })

    // Should fail due to missing typedoc folder
    const promise = build(configWithMissingFolder)
    await expect(promise).rejects.toThrow('Typedoc folder')
  })

  test('should ignore typedoc warnings when configured to do so', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'API Doc', href: '/docs/api-doc' }],
        }),
      },
      {
        path: './docs/api-doc.mdx',
        content: `---
title: API Documentation
description: Generated API docs
---

## API Documentation

<Typedoc src="api/non-existent" />
`,
      },
      {
        path: './typedoc/api/client.mdx',
        content: `## Client API

\`\`\`typescript
interface Client {
  signIn(): Promise<void>;
  signOut(): Promise<void>;
}
\`\`\`
`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
        ignoreWarnings: {
          docs: {
            'api-doc.mdx': ['typedoc-not-found'],
          },
          partials: {},
          typedoc: {},
          tooltips: {},
        },
      }),
    )

    // Warning should be suppressed
    expect(output).not.toContain('warning Typedoc api/non-existent.mdx not found')
    expect(output).toBe('')
  })

  test('should validate heading hashes within typedoc content', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'API Doc', href: '/docs/api-doc' },
            { title: 'Reference', href: '/docs/reference' },
          ],
        }),
      },
      {
        path: './docs/api-doc.mdx',
        content: `---
title: API Documentation
description: Generated API docs
---

# API Documentation

<Typedoc src="api/client-with-sections" />
`,
      },
      {
        path: './docs/reference.mdx',
        content: `---
title: API Reference
description: Reference to API docs
---

# API Reference

[Client API Methods](/docs/api-doc#client-methods)
[Invalid Section](/docs/api-doc#non-existent-section)
`,
      },
      {
        path: './typedoc/api/client-with-sections.mdx',
        content: `## Client API

## Client Methods

\`\`\`typescript
interface Client {
  signIn(): Promise<void>;
  signOut(): Promise<void>;
}
\`\`\`
`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    // Valid heading hash should not produce warning
    expect(output).not.toContain('warning Hash "client-methods" not found in /docs/api-doc')

    // Invalid heading hash should produce warning
    expect(output).toContain('warning Hash "non-existent-section" not found in /docs/api-doc')
  })

  test('should handle missing src attribute in Typedoc component', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'API Doc', href: '/docs/api-doc' }],
        }),
      },
      {
        path: './docs/api-doc.mdx',
        content: `---
title: API Documentation
description: Generated API docs
---

# API Documentation

<Typedoc />
`,
      },
      {
        path: './typedoc/api/client.mdx',
        content: `## Client API`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    // Should warn about missing src attribute
    expect(output).toContain('warning <Typedoc /> component has no "src" attribute')
  })

  test('Should fail it typedoc file links to a non-existent file', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'API Doc', href: '/docs/api-doc' }],
        }),
      },
      {
        path: './typedoc/api/client.mdx',
        content: `[Non-existent File](/docs/non-existent-file)`,
      },
      {
        path: './docs/api-doc.mdx',
        content: `---
title: API Documentation
description: Generated API docs
---

# API Documentation

<Typedoc src="api/client" />
`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    expect(output).toContain(
      'warning Matching file not found for path: /docs/non-existent-file. Expected file to exist at /docs/non-existent-file.mdx',
    )
  })

  test('Should fail if typedoc file links to non-existent hash', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'API Doc', href: '/docs/api-doc' },
            { title: 'Overview', href: '/docs/overview' },
          ],
        }),
      },
      {
        path: './docs/overview.mdx',
        content: `---
title: Overview
description: Overview of the API
---

# Overview

`,
      },
      {
        path: './typedoc/api/client.mdx',
        content: `[Non-existent Hash](/docs/overview#non-existent-hash)`,
      },
      {
        path: './docs/api-doc.mdx',
        content: `---
title: API Documentation
description: Generated API docs
---

# API Documentation

<Typedoc src="api/client" />
`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    expect(output).toContain('Hash "non-existent-hash" not found in /docs/overview')
  })

  test('should embed typedoc into the doc', async () => {
    const { tempDir, readFile } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'API Doc', href: '/docs/api-doc' }],
        }),
      },
      {
        path: './typedoc/api/client.mdx',
        content: `## Client API`,
      },
      {
        path: './docs/api-doc.mdx',
        content: `---
title: API Documentation
description: Generated API docs
---

## API Documentation

<Typedoc src="api/client" />
`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    expect(output).toBe('')

    expect(await readFile('./dist/api-doc.mdx')).toContain('Client API')
  })

  test('should embed typedoc into a sdk scoped doc', async () => {
    const { tempDir, readFile } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'API Doc', href: '/docs/api-doc' }],
        }),
      },
      {
        path: './typedoc/api/client.mdx',
        content: `## Client API`,
      },
      {
        path: './docs/api-doc.mdx',
        content: `---
title: API Documentation
description: Generated API docs
sdk: react, nextjs
---

## API Documentation

<Typedoc src="api/client" />
`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react', 'nextjs'],
      }),
    )

    expect(output).toBe('')

    expect(await readFile('./dist/react/api-doc.mdx')).toContain('Client API')
    expect(await readFile('./dist/nextjs/api-doc.mdx')).toContain('Client API')
  })

  test('Links in typedoc pointing to sdk scoped doc, used in an sdk scoped doc, should be replaced with <SDKLink />', async () => {
    const { tempDir, readFile } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Doc 1', href: '/docs/reference/react/doc-1' },
            { title: 'Doc 2', href: '/docs/doc-2' },
          ],
        }),
      },
      {
        path: './docs/reference/doc-1.mdx',
        content: `---
title: Doc 1
sdk: react, nextjs
---

Doc Content`,
      },
      {
        path: './_typedoc/doc.mdx',
        content: `[Doc 1](/docs/reference/doc-1)`,
      },
      {
        path: './docs/doc-2.mdx',
        content: `---
title: Doc 2
sdk: expo, nextjs
---

<Typedoc src="doc" />`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        typedocPath: '../_typedoc',
        validSdks: ['react', 'expo', 'nextjs'],
      }),
    )

    expect(await readFile('./dist/expo/doc-2.mdx')).toBe(`---
title: Doc 2
sdk: expo, nextjs
sdkScoped: "true"
canonical: /docs/:sdk:/doc-2
availableSdks: expo,nextjs
notAvailableSdks: react
activeSdk: expo
sourceFile: /docs/doc-2.mdx
---

<SDKLink href="/docs/:sdk:/reference/doc-1" sdks={["react","nextjs"]}>Doc 1</SDKLink>
`)
  })
})

describe('API Errors Generation', () => {
  test('should generate api errors', async () => {
    const { tempDir, readFile } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Backend API', href: '/docs/guides/development/errors/backend-api' },
            { title: 'Frontend API', href: '/docs/guides/development/errors/frontend-api' },
            { title: 'Platform API', href: '/docs/guides/development/errors/platform-api' },
          ],
        }),
      },
      {
        path: './data/api_errors.json',
        content: JSON.stringify([
          {
            name: 'BackendOnly',
            description:
              'BackendOnly is returned by the Backend API. See [Error.WithRetryAfter], [BackendOnly], [BackendOnlyOther], [BackendOnly.Other], [Other_error], and [_Other]. The <operation> placeholder is literal. Keep map[string]string and [BackendOnly]`()` intact. Treat {id} and {"error": 1} as literals.',
            status: 400,
            shortMessage: 'Backend error',
            longMessage: 'A Backend API error occurred.',
            code: 'backend_error',
            meta: { param_name: '<paramName>' },
            usage: { bapi: true, fapi: false, plapi: false },
            file: 'backend.go',
          },
          {
            name: 'FrontendOnly',
            description:
              'FrontendOnly is returned by the Frontend API with `_is_native={1|true}`, `[Bar]`, and ``[Bar] ` x``.',
            status: 401,
            shortMessage: 'Frontend error',
            longMessage: 'A Frontend API error occurred.',
            code: 'frontend_error',
            usage: { bapi: false, fapi: true, plapi: false },
            file: 'frontend.go',
          },
          {
            name: 'PlatformOnly',
            description: 'PlatformOnly is returned by the Platform API.',
            status: 403,
            shortMessage: 'Platform error',
            longMessage: 'A Platform API error occurred.',
            code: 'platform_error',
            usage: { bapi: false, fapi: false, plapi: true },
            file: 'platform.go',
          },
          {
            name: 'SharedBackendAndPlatform',
            status: 404,
            shortMessage: 'Shared error',
            code: 'shared_error',
            usage: { bapi: true, fapi: false, plapi: true },
            file: 'shared.go',
          },
        ]),
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
        flags: {
          skipApiErrors: false,
          skipGit: true,
        },
      }),
    )

    expect(output).toBe('')

    const bapi = await readFile('./dist/guides/development/errors/backend-api.mdx')
    const fapi = await readFile('./dist/guides/development/errors/frontend-api.mdx')
    const plapi = await readFile('./dist/guides/development/errors/platform-api.mdx')

    expect(bapi).toContain('title: Backend API errors')
    expect(fapi).toContain('title: Frontend API errors')
    expect(fapi).toContain(
      '`FrontendOnly` is returned by the Frontend API with `_is_native={1|true}`, `[Bar]`, and ``[Bar] ` x``.',
    )
    expect(plapi).toContain('title: Platform API errors')
    expect(bapi).toContain(
      '`BackendOnly` is returned by the Backend API. See `Error.WithRetryAfter`, `BackendOnly`, `BackendOnlyOther`, `BackendOnly.Other`, `Other_error`, and `_Other`. The \\<operation> placeholder is literal. Keep map\\[string]string and <code>BackendOnly</code>`()` intact. Treat \\{id} and \\{"error": 1} as literals.',
    )

    // Headings
    expect(bapi).toContain('## Backend')
    expect(fapi).toContain('## Frontend')
    expect(plapi).toContain('## Platform')

    // API-specific and shared errors
    expect(bapi).toContain('### <code><wbr />Backend<wbr />Only</code>')
    expect(bapi).toContain('### <code><wbr />Shared<wbr />Backend<wbr />And<wbr />Platform</code>')
    expect(bapi).not.toContain('<wbr />Platform<wbr />Only')
    expect(fapi).toContain('### <code><wbr />Frontend<wbr />Only</code>')
    expect(fapi).not.toContain('<wbr />Platform<wbr />Only')
    expect(plapi).toContain('### <code><wbr />Platform<wbr />Only</code>')
    expect(plapi).toContain('### <code><wbr />Shared<wbr />Backend<wbr />And<wbr />Platform</code>')
    expect(plapi).not.toContain('<wbr />Frontend<wbr />Only')

    // Each block is the HTTP response body, with the wire field names. `meta` appears only when the error has one.
    expect(bapi).toContain(`\`\`\`json {{ filename: 'Status Code: 400' }}
{
  "errors": [
    {
      "message": "Backend error",
      "long_message": "A Backend API error occurred.",
      "code": "backend_error",
      "meta": {
        "param_name": "<paramName>"
      }
    }
  ]
}
\`\`\``)
    expect(fapi).toContain(`\`\`\`json {{ filename: 'Status Code: 401' }}
{
  "errors": [
    {
      "message": "Frontend error",
      "long_message": "A Frontend API error occurred.",
      "code": "frontend_error"
    }
  ]
}
\`\`\``)
    expect(plapi).toContain(`\`\`\`json {{ filename: 'Status Code: 403' }}
{
  "errors": [
    {
      "message": "Platform error",
      "long_message": "A Platform API error occurred.",
      "code": "platform_error"
    }
  ]
}
\`\`\``)

    // Without a long message, the API sends the short message as `long_message`
    expect(plapi).toContain(`\`\`\`json {{ filename: 'Status Code: 404' }}
{
  "errors": [
    {
      "message": "Shared error",
      "long_message": "Shared error",
      "code": "shared_error"
    }
  ]
}
\`\`\``)

    for (const page of [bapi, fapi, plapi]) {
      expect(page).not.toContain('"shortMessage":')
      expect(page).not.toContain('"longMessage":')
    }
    for (const page of [fapi, plapi]) {
      expect(page).not.toContain('"meta":')
    }
  })

  test('should derive sentence-case section headings from Go filenames', async () => {
    const files = [
      'instance_settings.go',
      'jwt_templates.go',
      'redirect_urls.go',
      'enterprise_sso.go',
      'oauth_application.go',
      'totp.go',
      'apikeys.go',
      'awscognito.go',
      'oauth2_idp.go',
      'sign_in_tokens.go',
      'agent_tasks.go',
      'cimd_client.go',
      'easie.go',
      'github_student_pack.go',
    ]

    const { tempDir, readFile } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Backend API', href: '/docs/guides/development/errors/backend-api' },
            { title: 'Frontend API', href: '/docs/guides/development/errors/frontend-api' },
            { title: 'Platform API', href: '/docs/guides/development/errors/platform-api' },
          ],
        }),
      },
      {
        path: './data/api_errors.json',
        content: JSON.stringify(
          files.map((file, i) => ({
            name: `Error${i}`,
            status: 400,
            shortMessage: 'Error',
            code: `error_${i}`,
            usage: { bapi: true, fapi: false, plapi: false },
            file,
          })),
        ),
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
        flags: {
          skipApiErrors: false,
          skipGit: true,
        },
      }),
    )

    expect(output).toBe('')

    const headings = (await readFile('./dist/guides/development/errors/backend-api.mdx'))
      .split('\n')
      .filter((line) => line.startsWith('## '))

    expect(headings).toEqual([
      '## Agent Tasks',
      '## API keys',
      '## AWS Cognito',
      '## CIMD client',
      '## EASIE',
      '## Enterprise SSO',
      '## GitHub Student Pack',
      '## Instance settings',
      '## JWT templates',
      '## OAuth 2.0 IdP',
      '## OAuth application',
      '## Redirect URLs',
      '## Sign-in tokens',
      '## TOTP',
    ])
  })
})

describe('LLMs', () => {
  test('Should output llms.txt overview', async () => {
    const { tempDir, readFile } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'API Doc', href: '/docs/api-doc' }],
        }),
      },
      {
        path: './docs/api-doc.mdx',
        content: `---
title: API Documentation
description: Generated API docs
---

# API Documentation
`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
        llms: {
          overviewPath: 'llms.txt',
        },
      }),
    )

    expect(await readFile('./dist/llms.txt')).toEqual(`# Clerk

Search these docs: \`{{SITE_URL}}/docs/search.md?q=<query>\` (optional \`&sdk=<sdk>\`). Append \`.md\` to a docs page URL for markdown (the API references are OpenAPI specs instead).

## Docs

- [API Documentation]({{SITE_URL}}/docs/api-doc.md): Generated API docs`)
  })

  test('Should collapse /index in llms.txt URLs', async () => {
    const { tempDir, readFile } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Home', href: '/docs/index' },
            { title: 'Guides', href: '/docs/guides/index' },
          ],
        }),
      },
      {
        path: './docs/index.mdx',
        content: `---
title: Home
description: Welcome to the docs
---

# Welcome
`,
      },
      {
        path: './docs/guides/index.mdx',
        content: `---
title: Guides
description: Guides overview
---

# Guides
`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
        llms: {
          overviewPath: 'llms.txt',
        },
      }),
    )

    expect(await readFile('./dist/llms.txt')).toEqual(`# Clerk

Search these docs: \`{{SITE_URL}}/docs/search.md?q=<query>\` (optional \`&sdk=<sdk>\`). Append \`.md\` to a docs page URL for markdown (the API references are OpenAPI specs instead).

## Docs

- [Home]({{SITE_URL}}/docs.md): Welcome to the docs
- [Guides]({{SITE_URL}}/docs/guides.md): Guides overview`)
  })

  test('Should group SDK-scoped pages under sub-headers in llms.txt overview', async () => {
    const { tempDir, readFile } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Generic Doc', href: '/docs/generic-doc' },
            { title: 'SDK Doc', href: '/docs/sdk-doc' },
          ],
        }),
      },
      {
        path: './docs/generic-doc.mdx',
        content: `---
title: Generic Doc
description: A generic guide
---

# Generic Doc
`,
      },
      {
        path: './docs/sdk-doc.mdx',
        content: `---
title: SDK Doc
description: An SDK-scoped guide
sdk: nextjs, react
---

# SDK Doc
`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['nextjs', 'react'],
        llms: {
          overviewPath: 'llms.txt',
        },
      }),
    )

    expect(await readFile('./dist/llms.txt')).toEqual(`# Clerk

Search these docs: \`{{SITE_URL}}/docs/search.md?q=<query>\` (optional \`&sdk=<sdk>\`). Append \`.md\` to a docs page URL for markdown (the API references are OpenAPI specs instead).

## Docs

- [Generic Doc]({{SITE_URL}}/docs/generic-doc.md): A generic guide

### Next.js

- [SDK Doc]({{SITE_URL}}/docs/nextjs/sdk-doc.md): An SDK-scoped guide

### React

- [SDK Doc]({{SITE_URL}}/docs/react/sdk-doc.md): An SDK-scoped guide`)
  })

  test('Should group reference/<sdk>/ pages and URL-aliased SDKs under their SDK sub-header', async () => {
    const { tempDir, readFile } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Generic Guide', href: '/docs/generic-guide' },
            { title: 'Vue Plugin', href: '/docs/reference/vue/clerk-plugin' },
            { title: 'Astro Middleware', href: '/docs/reference/astro/clerk-middleware' },
            { title: 'JS Overview', href: '/docs/reference/javascript/overview' },
            { title: 'Express Middleware', href: '/docs/reference/express/clerk-middleware' },
          ],
        }),
      },
      {
        path: './docs/generic-guide.mdx',
        content: `---
title: Generic Guide
description: A generic guide
---

# Generic Guide
`,
      },
      {
        path: './docs/reference/vue/clerk-plugin.mdx',
        content: `---
title: clerkPlugin
description: Vue clerkPlugin reference
---

# clerkPlugin
`,
      },
      {
        path: './docs/reference/astro/clerk-middleware.mdx',
        content: `---
title: clerkMiddleware (Astro)
description: Astro middleware reference
---

# clerkMiddleware
`,
      },
      {
        path: './docs/reference/javascript/overview.mdx',
        content: `---
title: JavaScript Overview
description: JS frontend SDK overview
---

# JavaScript Overview
`,
      },
      {
        path: './docs/reference/express/clerk-middleware.mdx',
        content: `---
title: clerkMiddleware (Express)
description: Express middleware reference
---

# clerkMiddleware
`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['vue', 'astro', 'js-frontend', 'expressjs'],
        llms: {
          overviewPath: 'llms.txt',
        },
      }),
    )

    expect(await readFile('./dist/llms.txt')).toEqual(`# Clerk

Search these docs: \`{{SITE_URL}}/docs/search.md?q=<query>\` (optional \`&sdk=<sdk>\`). Append \`.md\` to a docs page URL for markdown (the API references are OpenAPI specs instead).

## Docs

- [Generic Guide]({{SITE_URL}}/docs/generic-guide.md): A generic guide

### Vue

- [clerkPlugin]({{SITE_URL}}/docs/vue/reference/clerk-plugin.md): Vue clerkPlugin reference

### Astro

- [clerkMiddleware (Astro)]({{SITE_URL}}/docs/astro/reference/clerk-middleware.md): Astro middleware reference

### JavaScript

- [JavaScript Overview]({{SITE_URL}}/docs/js-frontend/reference/overview.md): JS frontend SDK overview

### Express

- [clerkMiddleware (Express)]({{SITE_URL}}/docs/expressjs/reference/clerk-middleware.md): Express middleware reference`)
  })
})

describe('Multiple document variants for pages', () => {
  test('Should pick up and use the react specific version of the doc', async () => {
    const { tempDir, readFile, listFiles } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'sectioned',
          navigation: [{ title: 'Section', topNav: true, items: [{ title: 'API Doc', href: '/docs/api-doc' }] }],
        }),
      },
      {
        path: './docs/api-doc.mdx',
        content: `---
title: API Documentation
description: x
sdk: nextjs, expo
---

Documentation specific to Next.js and Expo`,
      },
      {
        path: './docs/api-doc.react.mdx',
        content: `---
title: API Documentation for React
description: x
---

Documentation specific to React.js`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react', 'nextjs', 'expo'],
      }),
    )

    expect(output).toBe('')

    expect(JSON.parse(await readFile('./dist/manifest.json'))).toEqual({
      flags: {},
      navigation: {
        default: {
          type: 'sectioned',
          sections: [
            {
              title: 'Section',
              items: [
                {
                  title: 'API Doc',
                  href: '/docs/:sdk:/api-doc',
                  sdk: ['nextjs', 'expo', 'react'],
                },
              ],
            },
          ],
        },
      },
    })

    expect(await readFile('./dist/nextjs/api-doc.mdx')).toBe(`---
title: API Documentation
description: x
sdk: nextjs, expo, react
sdkScoped: "true"
canonical: /docs/:sdk:/api-doc
availableSdks: nextjs,expo,react
notAvailableSdks: ""
activeSdk: nextjs
sourceFile: /docs/api-doc.mdx
---

Documentation specific to Next.js and Expo
`)

    expect(await readFile('./dist/expo/api-doc.mdx')).toBe(`---
title: API Documentation
description: x
sdk: nextjs, expo, react
sdkScoped: "true"
canonical: /docs/:sdk:/api-doc
availableSdks: nextjs,expo,react
notAvailableSdks: ""
activeSdk: expo
sourceFile: /docs/api-doc.mdx
---

Documentation specific to Next.js and Expo
`)

    expect(await readFile('./dist/react/api-doc.mdx')).toBe(`---
title: API Documentation for React
description: x
sdkScoped: "true"
canonical: /docs/:sdk:/api-doc
sdk: nextjs, expo, react
availableSdks: nextjs,expo,react
notAvailableSdks: ""
activeSdk: react
sourceFile: /docs/api-doc.react.mdx
---

Documentation specific to React.js
`)

    expect(await readFile('./dist/api-doc.mdx')).toBe(`---
metadata:
  title: API Documentation
description: x
template: wide
redirectPage: "true"
availableSdks: nextjs,expo,react
notAvailableSdks: ""
search:
  exclude: true
canonical: /docs/:sdk:/api-doc
---
<SDKDocRedirectPage title="API Documentation" description="x" href="/docs/:sdk:/api-doc" sdks={["nextjs","expo","react"]} />`)

    expect(await listFiles('dist/')).toEqual([
      'api-doc.mdx',
      'directory.json',
      'expo/api-doc.mdx',
      'links.json',
      'manifest.json',
      'nextjs/api-doc.mdx',
      'react/api-doc.mdx',
    ])
  })

  test('Should pick up and use the sdk specific version of the doc', async () => {
    const { tempDir, readFile, listFiles } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'sectioned',
          navigation: [{ title: 'Section', topNav: true, items: [{ title: 'Test', href: '/docs/test' }] }],
        }),
      },
      {
        path: './docs/test.mdx',
        content: `---
title: Documentation
sdk: react
---

Documentation specific to React`,
      },
      {
        path: './docs/test.nextjs.mdx',
        content: `---
title: Documentation for Next.js
sdk: nextjs
---

Documentation specific to Next.js`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react', 'nextjs'],
      }),
    )

    expect(JSON.parse(await readFile('./dist/manifest.json'))).toEqual({
      flags: {},
      navigation: {
        default: {
          type: 'sectioned',
          sections: [
            {
              title: 'Section',
              items: [
                {
                  title: 'Test',
                  href: '/docs/:sdk:/test',
                  sdk: ['react', 'nextjs'],
                },
              ],
            },
          ],
        },
      },
    })

    expect(await readFile('./dist/nextjs/test.mdx')).toBe(`---
title: Documentation for Next.js
sdk: react, nextjs
sdkScoped: "true"
canonical: /docs/:sdk:/test
availableSdks: react,nextjs
notAvailableSdks: ""
activeSdk: nextjs
sourceFile: /docs/test.nextjs.mdx
---

Documentation specific to Next.js
`)

    expect(await readFile('./dist/react/test.mdx')).toBe(`---
title: Documentation
sdk: react, nextjs
sdkScoped: "true"
canonical: /docs/:sdk:/test
availableSdks: react,nextjs
notAvailableSdks: ""
activeSdk: react
sourceFile: /docs/test.mdx
---

Documentation specific to React
`)

    expect(await readFile('./dist/test.mdx')).toBe(`---
metadata:
  title: Documentation
template: wide
redirectPage: "true"
availableSdks: react,nextjs
notAvailableSdks: ""
search:
  exclude: true
canonical: /docs/:sdk:/test
---
<SDKDocRedirectPage title="Documentation" href="/docs/:sdk:/test" sdks={["react","nextjs"]} />`)

    expect(await listFiles('dist/')).toEqual([
      'directory.json',
      'links.json',
      'manifest.json',
      'nextjs/test.mdx',
      'react/test.mdx',
      'test.mdx',
    ])
  })

  test('Should have correct sdks in <SDKLink />', async () => {
    const { tempDir, readFile } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'API Doc', href: '/docs/api-doc' },
            { title: 'Overview', href: '/docs/overview' },
          ],
        }),
      },
      {
        path: './docs/api-doc.mdx',
        content: `---
title: API Documentation
description: x
sdk: nextjs, expo
---

Documentation specific to Next.js and Expo`,
      },
      {
        path: './docs/api-doc.react.mdx',
        content: `---
title: API Documentation for React
description: x
---

Documentation specific to React.js`,
      },
      {
        path: './docs/overview.mdx',
        content: `---
title: Overview
description: x
---

[API Doc](/docs/api-doc)`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react', 'nextjs', 'expo'],
      }),
    )

    expect(await readFile('./dist/overview.mdx')).toBe(`---
title: Overview
description: x
sdkScoped: "false"
canonical: /docs/overview
sourceFile: /docs/overview.mdx
---

<SDKLink href="/docs/:sdk:/api-doc" sdks={["nextjs","expo","react"]}>API Doc</SDKLink>
`)
  })

  test('Should work with dev mode', async () => {
    const { tempDir, readFile, writeFile, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'API Doc', href: '/docs/api-doc' },
            { title: 'Overview', href: '/docs/overview' },
          ],
        }),
      },
      {
        path: './docs/api-doc.mdx',
        content: `---
title: API Documentation
description: x
sdk: nextjs, expo
---

Documentation specific to Next.js and Expo`,
      },
      {
        path: './docs/api-doc.react.mdx',
        content: `---
title: API Documentation for React
description: x
---

Documentation specific to React.js`,
      },
      {
        path: './docs/overview.mdx',
        content: `---
title: Overview
description: x
---

[API Doc](/docs/api-doc)`,
      },
    ])

    const config = await createConfig({
      ...baseConfig,
      basePath: tempDir,
      validSdks: ['react', 'nextjs', 'expo'],
    })
    const store = createBlankStore(true)
    const invalidate = invalidateFile(store, config)

    await build(config, store)

    expect(await readFile('./dist/react/api-doc.mdx')).toBe(`---
title: API Documentation for React
description: x
sdkScoped: "true"
canonical: /docs/:sdk:/api-doc
sdk: nextjs, expo, react
availableSdks: nextjs,expo,react
notAvailableSdks: ""
activeSdk: react
sourceFile: /docs/api-doc.react.mdx
---

Documentation specific to React.js
`)

    await writeFile(
      './docs/api-doc.react.mdx',
      `---
title: API Documentation for React
description: x
---

Updated Documentation specific to React.js
`,
    )

    invalidate(pathJoin('./docs/api-doc.react.mdx'))

    await build(config, store)

    expect(await readFile('./dist/react/api-doc.mdx')).toBe(`---
title: API Documentation for React
description: x
sdkScoped: "true"
canonical: /docs/:sdk:/api-doc
sdk: nextjs, expo, react
availableSdks: nextjs,expo,react
notAvailableSdks: ""
activeSdk: react
sourceFile: /docs/api-doc.react.mdx
---

Updated Documentation specific to React.js
`)
  })

  test('processes navigation with nested collapsible items and SDK-specific variants', async () => {
    const { tempDir, readFile } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'sectioned',
          navigation: [
            {
              title: 'Section',
              topNav: true,
              items: [
                {
                  title: 'Docs',
                  items: [
                    { title: 'Doc 1', items: [{ title: 'Doc 1', href: '/docs/doc-1' }] },
                    { title: 'Doc 1', href: '/docs/doc-1' },
                    { title: 'Doc 2', href: '/docs/doc-2' },
                    {
                      title: 'Doc 3 & 4',
                      items: [
                        { title: 'Doc 3', href: '/docs/doc-3' },
                        { title: 'Doc 4', href: '/docs/doc-4' },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        }),
      },
      {
        path: './docs/doc-1.mdx',
        content: `---
title: Doc 1
sdk: nextjs
---

# Doc 1`,
      },
      {
        path: './docs/doc-1.react.mdx',
        content: `---
title: Doc 1 for React
sdk: react
---

# Doc 1 for React`,
      },
      {
        path: './docs/doc-1.expo.mdx',
        content: `---
title: Doc 1 for Expo
sdk: expo
---

# Doc 1 for Expo`,
      },
      {
        path: './docs/doc-2.mdx',
        content: `---
title: Doc 2
---

# Doc 2`,
      },
      {
        path: './docs/doc-3.mdx',
        content: `---
title: Doc 3
sdk: vue
---

# Doc 3`,
      },
      {
        path: './docs/doc-4.mdx',
        content: `---
title: Doc 4
sdk: react
---

# Doc 4`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react', 'nextjs', 'expo', 'vue'],
      }),
    )

    expect(JSON.parse(await readFile('./dist/manifest.json'))).toEqual({
      flags: {},
      navigation: {
        default: {
          type: 'sectioned',
          sections: [
            {
              title: 'Section',
              items: [
                {
                  title: 'Docs',
                  items: [
                    {
                      title: 'Doc 1',
                      sdk: ['nextjs', 'react', 'expo'],
                      items: [
                        {
                          href: '/docs/:sdk:/doc-1',
                          title: 'Doc 1',
                          sdk: ['nextjs', 'react', 'expo'],
                        },
                      ],
                    },
                    {
                      href: '/docs/:sdk:/doc-1',
                      title: 'Doc 1',
                      sdk: ['nextjs', 'react', 'expo'],
                    },
                    {
                      href: '/docs/doc-2',
                      title: 'Doc 2',
                    },
                    {
                      title: 'Doc 3 & 4',
                      sdk: ['vue', 'react'],
                      items: [
                        {
                          href: '/docs/doc-3',
                          sdk: ['vue'],
                          title: 'Doc 3',
                        },
                        {
                          href: '/docs/doc-4',
                          sdk: ['react'],
                          title: 'Doc 4',
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      },
    })
  })
})

describe('Test tooltips', () => {
  test('Should embed tooltips into a doc', async () => {
    const { tempDir, readFile } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'API Doc', href: '/docs/api-doc' }],
        }),
      },
      {
        path: './docs/api-doc.mdx',
        content: `---
title: API Documentation
description: x
---

[Tooltip](!ABC)
`,
      },
      {
        path: './docs/_tooltips/ABC.mdx',
        content: `React.js is a framework or a library idk`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
        tooltips: {
          inputPath: '../docs/_tooltips',
          outputPath: './_tooltips',
        },
      }),
    )

    expect(await readFile('./dist/api-doc.mdx')).toBe(`---
title: API Documentation
description: x
sdkScoped: "false"
canonical: /docs/api-doc
sourceFile: /docs/api-doc.mdx
---

<Tooltip><TooltipTrigger>Tooltip</TooltipTrigger><TooltipContent>React.js is a framework or a library idk</TooltipContent></Tooltip>
`)
  })

  test('Should fail when an embedded tooltip makes the built doc invalid MDX', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'API Doc', href: '/docs/api-doc' }],
        }),
      },
      {
        path: './docs/api-doc.mdx',
        content: `---
title: API Documentation
description: x
---

- **[Term](!ABC):** Description
`,
      },
      {
        path: './docs/_tooltips/ABC.mdx',
        content: `**[Term](https://example.com)** is a thing`,
      },
    ])

    const promise = build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
        tooltips: {
          inputPath: '../docs/_tooltips',
          outputPath: './_tooltips',
        },
      }),
    )

    await expect(promise).rejects.toThrow('Built api-doc.mdx is not valid MDX')
  })

  test('Should embed a tooltip that opens with a bold link when the bold is inside the trigger', async () => {
    const { tempDir, readFile } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'API Doc', href: '/docs/api-doc' }],
        }),
      },
      {
        path: './docs/api-doc.mdx',
        content: `---
title: API Documentation
description: x
---

- [**Term**](!ABC): Description
`,
      },
      {
        path: './docs/_tooltips/ABC.mdx',
        content: `**[Term](https://example.com)** is a thing`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
        tooltips: {
          inputPath: '../docs/_tooltips',
          outputPath: './_tooltips',
        },
      }),
    )

    expect(await readFile('./dist/api-doc.mdx')).toContain(
      '<Tooltip><TooltipTrigger>**Term**</TooltipTrigger><TooltipContent>**[Term](https://example.com)** is a thing</TooltipContent></Tooltip>: Description',
    )
  })

  test('Should validate links in tooltips', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'API Doc', href: '/docs/api-doc' }],
        }),
      },
      {
        path: './docs/api-doc.mdx',
        content: `---
title: API Documentation
description: x
---

[Tooltip](!ABC)
`,
      },
      {
        path: './docs/_tooltips/ABC.mdx',
        content: `This is an invalid link [Invalid Link](/docs/invalid-link)`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
        tooltips: {
          inputPath: '../docs/_tooltips',
          outputPath: './_tooltips',
        },
      }),
    )

    expect(output).toContain(
      'warning Matching file not found for path: /docs/invalid-link. Expected file to exist at /docs/invalid-link.mdx',
    )
  })
})

describe('Output directory handling', () => {
  test('builds over a stale dist symlink left behind by dev mode', async () => {
    // `pnpm dev` symlinks dist/ into a temp dir; once the OS purges that temp dir the
    // link dangles. A standard build must still be able to replace it.
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Simple Test', href: '/docs/simple-test' }],
        }),
      },
      {
        path: './docs/simple-test.mdx',
        content: `---
title: Simple Test
description: This is a simple test page
---

Testing with a simple page.`,
      },
    ])

    const distPath = pathJoin('./dist')
    await fs.symlink(pathJoin('./this-target-does-not-exist'), distPath)
    expect(await fileExists(distPath)).toBe(false) // dangling: follows the link
    expect((await fs.lstat(distPath)).isSymbolicLink()).toBe(true) // but the entry is there

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['nextjs', 'react'],
      }),
    )

    expect(output).toBe('')
    expect((await fs.lstat(distPath)).isDirectory()).toBe(true)
    expect(await fileExists(pathJoin('./dist/simple-test.mdx'))).toBe(true)
  })

  test('builds over a live dist symlink without touching its target', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Simple Test', href: '/docs/simple-test' }],
        }),
      },
      {
        path: './docs/simple-test.mdx',
        content: `---
title: Simple Test
description: This is a simple test page
---

Testing with a simple page.`,
      },
      { path: './live-target/sentinel.txt', content: 'do not delete me' },
    ])

    await fs.symlink(pathJoin('./live-target'), pathJoin('./dist'))

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['nextjs', 'react'],
      }),
    )

    expect(output).toBe('')
    // lstat, not fileExists: the latter follows the link, so it would pass even if the build
    // wrote straight through a still-present symlink instead of replacing it.
    expect((await fs.lstat(pathJoin('./dist'))).isDirectory()).toBe(true)
    expect(await fileExists(pathJoin('./dist/simple-test.mdx'))).toBe(true)
    // Removing the link must not recurse into what it pointed at, nor write into it
    expect(await fileExists(pathJoin('./live-target/sentinel.txt'))).toBe(true)
    expect(await fileExists(pathJoin('./live-target/simple-test.mdx'))).toBe(false)
  })
})

describe('frontmatter tag field', () => {
  test('accepts tag: beta', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Beta Page', href: '/docs/beta-page' }],
        }),
      },
      {
        path: './docs/beta-page.mdx',
        content: `---
title: Beta Page
description: A page tagged as beta
tag: beta
---

Body content.`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    expect(output).toBe('')
  })

  test('accepts maintainer: community alongside a lifecycle tag', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Flutter Page', href: '/docs/flutter-page' }],
        }),
      },
      {
        path: './docs/flutter-page.mdx',
        content: `---
title: Flutter Page
description: A community-maintained page in beta
tag: beta
maintainer: community
---

Body content.`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    expect(output).toBe('')
  })

  test('rejects invalid maintainer value', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Bad Maintainer Page', href: '/docs/bad-maintainer-page' }],
        }),
      },
      {
        path: './docs/bad-maintainer-page.mdx',
        content: `---
title: Bad Maintainer Page
description: A page with an unsupported maintainer value
maintainer: partners
---

Body content.`,
      },
    ])

    const promise = build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    await expect(promise).rejects.toThrow('Invalid maintainer "partners" in frontmatter. Must be one of: community.')
  })

  test('rejects tag: community (community is a maintainer, not a lifecycle tag)', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Community Page', href: '/docs/community-page' }],
        }),
      },
      {
        path: './docs/community-page.mdx',
        content: `---
title: Community Page
description: A page tagged as community
tag: community
---

Body content.`,
      },
    ])

    const promise = build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    await expect(promise).rejects.toThrow(
      'Invalid tag "community" in frontmatter. Must be one of: experimental, beta, new, legacy, deprecated, removed.',
    )
  })

  test('accepts tag: deprecated', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Deprecated Page', href: '/docs/deprecated-page' }],
        }),
      },
      {
        path: './docs/deprecated-page.mdx',
        content: `---
title: Deprecated Page
description: A page tagged as deprecated
tag: deprecated
---

Body content.`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    expect(output).toBe('')
  })

  test('rejects invalid tag value', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Invalid Tag Page', href: '/docs/invalid-tag-page' }],
        }),
      },
      {
        path: './docs/invalid-tag-page.mdx',
        content: `---
title: Invalid Tag Page
description: A page with an unsupported tag value
tag: wip
---

Body content.`,
      },
    ])

    const promise = build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    await expect(promise).rejects.toThrow(
      'Invalid tag "wip" in frontmatter. Must be one of: experimental, beta, new, legacy, deprecated, removed.',
    )
  })

  test('accepts tag: legacy', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Legacy Page', href: '/docs/legacy-page' }],
        }),
      },
      {
        path: './docs/legacy-page.mdx',
        content: `---
title: Legacy Page
description: A page tagged as legacy
tag: legacy
---

Body content.`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    expect(output).toBe('')
  })
})

describe('status callouts', () => {
  test('[!BETA] blockquote parses without error', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Beta Callout', href: '/docs/beta-callout' }],
        }),
      },
      {
        path: './docs/beta-callout.mdx',
        content: `---
title: Beta Callout
description: A page with a beta callout
---

> [!BETA]
> This feature is in beta.`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    expect(output).toBe('')
  })

  test('[!LEGACY] blockquote parses without error', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Beta Callout', href: '/docs/beta-callout' }],
        }),
      },
      {
        path: './docs/beta-callout.mdx',
        content: `---
title: Beta Callout
description: A page with a beta callout
---

> [!LEGACY]
> This feature is in beta.`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    expect(output).toBe('')
  })

  test('[!EXPERIMENTAL] blockquote parses without error', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Beta Callout', href: '/docs/beta-callout' }],
        }),
      },
      {
        path: './docs/beta-callout.mdx',
        content: `---
title: Beta Callout
description: A page with a beta callout
---

> [!EXPERIMENTAL]
> This feature is in beta.`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    expect(output).toBe('')
  })

  test('[!DEPRECATED] with a body parses without error', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Deprecated Callout', href: '/docs/deprecated-callout' }],
        }),
      },
      {
        path: './docs/deprecated-callout.mdx',
        content: `---
title: Deprecated Callout
description: A page with a deprecated callout that has a body
---

> [!DEPRECATED]
> Use the new API instead.`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    expect(output).toBe('')
  })

  test('[!DEPRECATED] with no body fails the build', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Empty Deprecated Callout', href: '/docs/empty-deprecated-callout' }],
        }),
      },
      {
        path: './docs/empty-deprecated-callout.mdx',
        content: `---
title: Empty Deprecated Callout
description: A page with a deprecated callout that has no body
---

> [!DEPRECATED]`,
      },
    ])

    const promise = build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    await expect(promise).rejects.toThrow('[!DEPRECATED] callouts require a body explaining the replacement.')
  })

  test('[!REMOVED] with a body parses without error', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Removed Callout', href: '/docs/removed-callout' }],
        }),
      },
      {
        path: './docs/removed-callout.mdx',
        content: `---
title: Removed Callout
description: A page with a removed callout that names the replacement
---

> [!REMOVED]
> \`createRouteMatcher()\` was removed. Use resource-based auth checks instead.`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    expect(output).toBe('')
  })

  test('[!REMOVED] with no body fails the build', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Empty Removed Callout', href: '/docs/empty-removed-callout' }],
        }),
      },
      {
        path: './docs/empty-removed-callout.mdx',
        content: `---
title: Empty Removed Callout
description: A page with a removed callout that has no body
---

> [!REMOVED]`,
      },
    ])

    const promise = build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
      }),
    )

    await expect(promise).rejects.toThrow(
      '[!REMOVED] callouts require a body explaining the replacement or migration path.',
    )
  })
})

describe('Symlinked base paths', () => {
  test('resolves lastUpdated when basePath reaches the repo through a symlink', async () => {
    // `git rev-parse --show-toplevel` reports the canonical path, so a basePath that still
    // contains a symlink (macOS os.tmpdir(), /var -> /private/var) would miss every entry in
    // the commit-date map and silently drop lastUpdated. Constructed explicitly here so the
    // case is covered on Linux CI too, where /tmp is not a symlink.
    const { tempDir, initialCommitDate } = await createTempFiles(
      [
        {
          path: './docs/manifest.json',
          content: JSON.stringify({
            navigationType: 'flat',
            navigation: [{ title: 'Simple Test', href: '/docs/simple-test' }],
          }),
        },
        {
          path: './docs/simple-test.mdx',
          content: `---
title: Simple Test
description: This is a simple test page
---

Testing with a simple page.`,
        },
      ],
      { setupGit: true },
    )

    // createTempFiles returns <root>/scripts, a virtual path emulating __dirname, so link the
    // real root and reach the same tree through the link.
    const canonicalRoot = await fs.realpath(path.dirname(tempDir))
    const linkedRoot = `${canonicalRoot}-link`
    await fs.symlink(canonicalRoot, linkedRoot)
    onTestFinished(async () => {
      await fs.rm(linkedRoot, { force: true })
    })
    const symlinkedDir = path.join(linkedRoot, 'scripts')

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: symlinkedDir, // deliberately NOT canonicalized
        validSdks: ['nextjs', 'react'],
        flags: {
          skipGit: false,
          skipApiErrors: true,
        },
      }),
    )

    expect(output).toBe('')
    expect(await readFile(path.join(linkedRoot, './dist/simple-test.mdx'))).toContain(
      `lastUpdated: ${initialCommitDate.toISOString()}`,
    )
  })

  test('resolves lastUpdated for a doc reached through an in-tree symlinked directory', async () => {
    // The commit-date map is keyed by path.resolve(repoRoot, gitPath) (lexical), while lookups
    // are realpath'd (physical). They only stay in sync because getLastCommitDate canonicalizes
    // the *lookup* path, not just the repo root — so a doc reached through a symlink inside the
    // tree collapses to git's canonical key. Git never tracks a file *through* a symlink (it
    // records docs/real/page.mdx and the symlink node separately, never docs/aliased/page.mdx),
    // so the lexical map key is already canonical. Pins that invariant: if it broke, dates would
    // silently disappear for symlinked sections exactly as they did for symlinked base paths.
    const { pathJoin, git, initialCommitDate } = await createTempFiles(
      [
        {
          path: './docs/real/page.mdx',
          content: `---
title: Real Page
description: A real page under a real directory
---

Content.`,
        },
      ],
      { setupGit: true },
    )

    // Add an in-tree directory symlink (docs/aliased -> real) in a later commit, so the real
    // file's date (initialCommitDate) is distinct from the symlink's.
    await fs.symlink('real', pathJoin('docs/aliased'))
    await git!.add('.')
    const laterDate = new Date(initialCommitDate.getTime() + 86_400_000)
    await git!.commit('Add in-tree symlink', undefined, { '--date': laterDate.toISOString() })

    const getDate = getLastCommitDate({ docsPath: pathJoin('docs'), flags: { skipGit: false } } as Parameters<
      typeof getLastCommitDate
    >[0])

    const viaSymlink = await getDate(pathJoin('docs/aliased/page.mdx'))
    const viaCanonical = await getDate(pathJoin('docs/real/page.mdx'))

    // The file resolves through the symlink, and to its own commit date — not the symlink's.
    expect(viaCanonical?.toISOString()).toBe(initialCommitDate.toISOString())
    expect(viaSymlink?.toISOString()).toBe(initialCommitDate.toISOString())
  })
})

// These pin the requirement that manifest.<sdk>.json entries run through the exact same
// processing pipeline as the main manifest (frontmatter-sdk stamping, folder-sdk derivation,
// doc-not-found warnings, :sdk: injection, routable-link validation, <If> validation), and that
// the docsMap scope combination happens after every manifest entry is walked, not per-entry.
describe('SDK Manifest Files (manifest.<sdk>.json)', () => {
  test.each([
    ['android', 'ios'],
    ['ios', 'android'],
  ] as const)('manifest.%s.json rejects a page scoped only to %s', async (manifestSdk, pageSdk) => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [],
        }),
      },
      {
        path: `./docs/manifest.${manifestSdk}.json`,
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Shared Doc', href: '/docs/shared-doc' }],
        }),
      },
      {
        path: './docs/shared-doc.mdx',
        content: `---
title: Shared Doc
sdk: ${pageSdk}
---

Content for the wrong SDK manifest.`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['ios', 'android'],
      }),
    )

    // Reported as a fatal error (not a throw) so a manifest with several wrong-platform entries
    // surfaces them all in one build, the same as the tag/maintainer mismatch checks alongside it.
    expect(output).toContain(
      `Manifest item "Shared Doc" (/docs/shared-doc) is in manifest.${manifestSdk}.json, but that page cannot render for the manifest's owning SDK "${manifestSdk}". Base frontmatter SDKs: ["${pageSdk}"]. Distinct SDK variants: []. Move or remove the item, add "${manifestSdk}" to the base page's frontmatter sdk list if the same content supports it, or add a matching <page>.${manifestSdk}.mdx variant. Do not add sdk to the manifest; manifest sdk properties are not supported.`,
    )
  })

  test('an unsupported page can be suppressed with the standard .mdx ignoreWarnings key', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({ navigationType: 'flat', navigation: [] }),
      },
      {
        path: './docs/manifest.android.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Shared Doc', href: '/docs/shared-doc' }],
        }),
      },
      {
        path: './docs/shared-doc.mdx',
        content: `---\ntitle: Shared Doc\nsdk: ios\n---\n\nContent for the wrong SDK manifest.`,
      },
    ])

    // The error keys off the page's own .mdx path, not the manifest file, so a single page can be
    // suppressed without muting the check for every other page in manifest.android.json.
    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['ios', 'android'],
        ignoreWarnings: {
          ...baseConfig.ignoreWarnings,
          docs: { 'shared-doc.mdx': ['sdk-manifest-unsupported-page'] },
        },
      }),
    )

    expect(output).not.toContain('sdk-manifest-unsupported-page')
    expect(output).not.toContain('cannot render for')
  })

  test('an external link in an SDK manifest is exempt from page availability validation', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({ navigationType: 'flat', navigation: [] }),
      },
      {
        path: './docs/manifest.ios.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'External', href: 'https://example.com', target: '_blank' }],
        }),
      },
    ])

    await build(await createConfig({ ...baseConfig, basePath: tempDir, validSdks: ['ios', 'android'] }))

    const manifest = JSON.parse(await readFile(pathJoin('./dist/manifest.json')))
    expect(manifest.navigation.ios).toEqual({
      type: 'flat',
      items: [{ title: 'External', href: 'https://example.com', target: '_blank', sdk: ['ios'] }],
    })
  })

  test('a missing doc referenced from manifest.ios.json reports the same doc-not-found warning as the main manifest, attributed to manifest.ios.json', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [],
        }),
      },
      {
        path: './docs/manifest.ios.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Missing Doc', href: '/docs/missing-doc' }],
        }),
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['ios'],
      }),
    )

    // Same warning code/message the main manifest gets for a dangling href ...
    expect(output).toContain('warning Doc "Missing Doc" in manifest.json not found in the docs folder at')
    expect(output).toContain('/docs/missing-doc.mdx')
    // ... but attributed to the SDK manifest file, not docs/manifest.json (vfile-reporter only
    // prints a file's header when it — quiet: true — has messages, so this proves attribution).
    expect(output).toContain('manifest.ios.json')
  })

  test('a matching SDK variant makes the page available and supplies its tag frontmatter', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({ navigationType: 'flat', navigation: [] }),
      },
      {
        path: './docs/manifest.ios.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'User', href: '/docs/user', tag: 'beta' }],
        }),
      },
      {
        path: './docs/user.mdx',
        content: `---\ntitle: User\ndescription: The Android variant, untagged\nsdk: android\n---\n\nContent.`,
      },
      {
        path: './docs/user.ios.mdx',
        content: `---\ntitle: User\ndescription: The iOS variant, in beta\nsdk: ios\ntag: beta\n---\n\nContent.`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['ios', 'android'],
      }),
    )

    // The ios manifest renders the .ios variant, so its frontmatter is the side to agree with —
    // the base doc (the android variant here) has no say.
    expect(output).not.toContain('sidenav pill disagrees')
  })

  test('an SDK manifest tag disagreeing with that SDK variant frontmatter errors citing the variant file', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({ navigationType: 'flat', navigation: [] }),
      },
      {
        path: './docs/manifest.ios.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'User', href: '/docs/user', tag: 'legacy' }],
        }),
      },
      {
        path: './docs/user.mdx',
        content: `---\ntitle: User\ndescription: The Android variant, untagged\nsdk: android\n---\n\nContent.`,
      },
      {
        path: './docs/user.ios.mdx',
        content: `---\ntitle: User\ndescription: The iOS variant, in beta\nsdk: ios\ntag: beta\n---\n\nContent.`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['ios', 'android'],
      }),
    )

    expect(output).toContain(
      `Manifest item "User" sets "tag": "legacy" but /docs/user.ios.mdx sets "tag": "beta" in its frontmatter`,
    )
  })

  test('a folder in manifest.ios.json runs through the same folder-sdk pass as the main manifest (items keep their own frontmatter-derived sdk; the folder inherits the manifest root scope)', async () => {
    // NOTE on the exact expectation below (verified against build-docs.ts, not a stale
    // assumption): deriveManifestFolderSDKs only derives a folder's sdk from its children when
    // the folder's OWN sdk is still `undefined` going in. For the main manifest that's common
    // (rootSDK is always undefined, so an unscoped folder stays unscoped until this pass runs).
    // But every manifest.<sdk>.json entry has a *defined* rootSDK (`[sdk]`), and
    // applyManifestSDKScoping's first pass already fills any unscoped folder's `sdk` with that
    // inherited root scope before this pass ever runs — so by the time deriveManifestFolderSDKs
    // sees "iOS Folder" its sdk is already `['ios']` (non-undefined), which hits the "preserve an
    // explicit restriction even if children support more" branch and short-circuits before
    // looking at children at all. So a folder's own `sdk` in an SDK manifest is always just the
    // manifest's root scope, never a union derived from children — structurally, since rootSDK is
    // never undefined there. This is the same shared pass the main manifest uses (not bypassed —
    // that's exactly why the folder is scoped 'ios' instead of missing/undefined), it just can
    // never take the "derive from children" branch here. The *items themselves* still get their
    // own frontmatter-derived sdk from the itemCallback, unaffected by this.
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [],
        }),
      },
      {
        path: './docs/manifest.ios.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            {
              title: 'iOS Folder',
              items: [
                { title: 'iOS Only Doc', href: '/docs/ios-only-doc' },
                { title: 'Shared Doc', href: '/docs/shared-multi-doc' },
              ],
            },
          ],
        }),
      },
      {
        path: './docs/ios-only-doc.mdx',
        content: `---\ntitle: iOS Only Doc\nsdk: ios\n---\n\nContent.`,
      },
      {
        path: './docs/shared-multi-doc.mdx',
        content: `---\ntitle: Shared Doc\nsdk: ios, android\n---\n\nContent.`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['ios', 'android', 'expo'],
      }),
    )

    const manifest = JSON.parse(await readFile(pathJoin('./dist/manifest.json')))

    expect(manifest.navigation.ios).toEqual({
      type: 'flat',
      items: [
        {
          title: 'iOS Folder',
          sdk: ['ios'],
          items: [
            { title: 'iOS Only Doc', href: '/docs/ios-only-doc', sdk: ['ios'] },
            // Multi-SDK item keeps its own frontmatter sdk and gets :sdk: href injection, same as
            // it would in the main manifest — this part is unaffected by the folder-level nuance.
            { title: 'Shared Doc', href: '/docs/:sdk:/shared-multi-doc', sdk: ['ios', 'android'] },
          ],
        },
      ],
    })
  })

  test('a multi-SDK doc referenced from manifest.ios.json gets :sdk: href injection, and links to its SDK-scoped variant validate', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'sectioned',
          navigation: [{ title: 'Section', topNav: true, items: [{ title: 'Linker Doc', href: '/docs/linker-doc' }] }],
        }),
      },
      {
        path: './docs/linker-doc.mdx',
        content: `---
title: Linker Doc
description: Links to the ios-scoped variant of a doc that only exists via manifest.ios.json
---

[Multi Doc](/docs/ios/multi-doc)`,
      },
      {
        path: './docs/manifest.ios.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Multi Doc', href: '/docs/multi-doc' }],
        }),
      },
      {
        path: './docs/multi-doc.mdx',
        content: `---\ntitle: Multi Doc\nsdk: ios, android\n---\n\nContent.`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['ios', 'android'],
      }),
    )

    // No dangling-link warning: routableDocsMap was populated with the ios-scoped href for this
    // doc while processing manifest.ios.json, exactly like it is for the main manifest.
    expect(output).not.toContain('not found')

    const manifest = JSON.parse(await readFile(pathJoin('./dist/manifest.json')))
    expect(manifest.navigation.ios).toEqual({
      type: 'flat',
      items: [{ title: 'Multi Doc', href: '/docs/:sdk:/multi-doc', sdk: ['ios', 'android'] }],
    })
  })

  test('<If> validation runs for a doc reachable only via manifest.ios.json', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [],
        }),
      },
      {
        path: './docs/manifest.ios.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'iOS Only Doc', href: '/docs/ios-only-doc' }],
        }),
      },
      {
        path: './docs/ios-only-doc.mdx',
        content: `---
title: iOS Only Doc
sdk: ios
---

<If sdk="ios">
  iOS specific content, this is accepted.
</If>

<If sdk="android">
  This SDK isn't in the doc's frontmatter, this must be rejected.
</If>`,
      },
    ])

    const promise = build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['ios', 'android'],
      }),
    )

    // If the flattened corpus (`flatSDKScopedManifest`) didn't include entries sourced from
    // manifest.ios.json, this doc would never be found by validateIfComponents's
    // `flatSDKScopedManifest.filter(item => item.href === doc.file.href)` lookup, the whole
    // check would be skipped as "doc doesn't exist in the manifest", and BOTH <If> blocks above
    // (including the invalid one) would silently pass. Asserting the rejection proves the check
    // actually ran against this SDK-manifest-only doc.
    await expect(promise).rejects.toThrow(
      `<If /> component is attempting to filter to sdk "android" but it is not available in the docs frontmatter ["ios"]`,
    )
  })

  test('the same no-frontmatter href in both manifest.ios.json and manifest.android.json is scoped correctly in both, regardless of validSdks order', async () => {
    const files = [
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [],
        }),
      },
      {
        path: './docs/manifest.ios.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Shared Doc', href: '/docs/shared-doc' }],
        }),
      },
      {
        path: './docs/manifest.android.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Shared Doc', href: '/docs/shared-doc' }],
        }),
      },
      {
        path: './docs/shared-doc.mdx',
        content: `---\ntitle: Shared Doc\n---\n\nNo frontmatter sdk at all.`,
      },
    ]

    // Build twice with validSdks reversed, so manifestEntries walks manifest.ios.json then
    // manifest.android.json in one build, and the other way around in the other. Sequential
    // per-entry docsMap stamping (rather than combine-then-apply) would let whichever manifest is
    // walked FIRST claim the doc, hiding it — or scoping it wrong — for the manifest walked second.
    for (const validSdks of [
      ['ios', 'android'],
      ['android', 'ios'],
    ] as const) {
      const { tempDir, pathJoin } = await createTempFiles(files)

      await build(
        await createConfig({
          ...baseConfig,
          basePath: tempDir,
          validSdks,
        }),
      )

      const manifest = JSON.parse(await readFile(pathJoin('./dist/manifest.json')))

      expect(manifest.navigation.ios).toEqual({
        type: 'flat',
        items: [{ title: 'Shared Doc', href: '/docs/shared-doc', sdk: ['ios'] }],
      })
      expect(manifest.navigation.android).toEqual({
        type: 'flat',
        items: [{ title: 'Shared Doc', href: '/docs/shared-doc', sdk: ['android'] }],
      })
    }
  })

  // NOTE ON COVERAGE: this test does NOT and cannot black-box-pin the "any-universal-occurrence
  // wins" rule in the docsMap combine step (build-docs.ts ~608-643, `combinedItemSDKs` /
  // `scope.universal`). Verified by fault injection (see task-4-report.md fix addendum for full
  // detail and commands): breaking that rule's `scope.universal === true` guard so a universal
  // doc gets silently narrowed to a scoped manifest's SDKs still leaves the *entire* build-docs
  // test suite green, because nothing downstream reads the value that write stamps onto docsMap
  // (`doc.sdk`) - every consumer (serializeManifest, deriveManifestFolderSDKs, the core-docs write
  // pass that decides `sdkScoped`, etc.) reads `doc.frontmatter.sdk` / `doc.distinctSDKVariants` /
  // the manifest tree's own per-entry `item.sdk` instead. The two assertions below are true and
  // do exercise real, independently-useful behavior (an unscoped doc in the default manifest stays
  // unscoped there; the same doc referenced from manifest.ios.json still renders scoped to ios in
  // that entry's own output) - but neither can distinguish a correct combine step from a broken
  // one, so don't read this test as coverage of the universal-wins rule itself. If a later task
  // (see design doc tasks 8-11, site nav rendering) adds a real consumer of the docsMap sdk stamp,
  // add a dedicated test at that seam instead of relying on this one.
  test('the default entry never emits an SDK that has its own manifest, and a folder is no wider than its children', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'sectioned',
          navigation: [{ title: 'Section', topNav: true, items: [{ title: 'Shared', href: '/docs/shared' }] }],
        }),
      },
      {
        path: './docs/manifest.ios.json',
        content: JSON.stringify({ navigationType: 'flat', navigation: [{ title: 'Shared', href: '/docs/shared' }] }),
      },
      {
        path: './docs/shared.mdx',
        content: `---\ntitle: Shared\ndescription: x\nsdk: nextjs, ios\n---\n\nBoth.`,
      },
    ])

    await build(await createConfig({ ...baseConfig, basePath: tempDir, validSdks: ['nextjs', 'react', 'ios'] }))

    const manifest = JSON.parse(await readFile(pathJoin('./dist/manifest.json')))

    // The href still gets the :sdk: placeholder (the doc renders for two SDKs), but the default
    // tree, which never renders for ios, does not name ios — that is what keeps it CSS-hidden for
    // an ios reader before hydration swaps in the ios tree. The section's inherited root scope is
    // ['nextjs', 'react'] (react has no manifest of its own), yet no child renders for react, so
    // the section narrows to ['nextjs']: an inherited scope is a ceiling, not a claim. The ios
    // entry keeps the doc's full scope.
    expect(manifest.navigation.default).toEqual({
      type: 'sectioned',
      sections: [
        {
          title: 'Section',
          sdk: ['nextjs'],
          items: [{ title: 'Shared', href: '/docs/:sdk:/shared', sdk: ['nextjs'] }],
        },
      ],
    })
    expect(manifest.navigation.ios).toEqual({
      type: 'flat',
      items: [{ title: 'Shared', href: '/docs/:sdk:/shared', sdk: ['nextjs', 'ios'] }],
    })
  })

  test('a no-frontmatter href listed unscoped in the default manifest and referenced from manifest.ios.json renders correctly and independently in both entries', async () => {
    const { tempDir, pathJoin } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'sectioned',
          navigation: [{ title: 'Section', topNav: true, items: [{ title: 'Shared Doc', href: '/docs/shared-doc' }] }],
        }),
      },
      {
        path: './docs/manifest.ios.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Shared Doc', href: '/docs/shared-doc' }],
        }),
      },
      {
        path: './docs/shared-doc.mdx',
        content: `---\ntitle: Shared Doc\ndescription: x\n---\n\nNo frontmatter sdk.`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['ios', 'android'],
      }),
    )

    const manifest = JSON.parse(await readFile(pathJoin('./dist/manifest.json')))

    // In the default nav it carries the main manifest's derived root scope: every SDK without
    // its own manifest.<sdk>.json (here only android, since ios has one). That is what CSS-hides
    // it for ios readers before hydration swaps in the ios tree ...
    expect(manifest.navigation.default).toEqual({
      type: 'sectioned',
      sections: [
        {
          title: 'Section',
          sdk: ['android'],
          items: [{ title: 'Shared Doc', href: '/docs/shared-doc', sdk: ['android'] }],
        },
      ],
    })
    // ... and the ios manifest entry renders it scoped to ios (inherited from manifest.ios.json's
    // own rootSDK) - this is that entry's own independent computation, not a read of any
    // cross-manifest combined state.
    expect(manifest.navigation.ios).toEqual({
      type: 'flat',
      items: [{ title: 'Shared Doc', href: '/docs/shared-doc', sdk: ['ios'] }],
    })
  })

  test('a manifest.<sdk>.json declaring navigationType "sectioned" fails the build with a clear error', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'sectioned',
          navigation: [],
        }),
      },
      {
        path: './docs/manifest.ios.json',
        content: JSON.stringify({
          navigationType: 'sectioned',
          navigation: [],
        }),
      },
    ])

    const promise = build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['ios'],
      }),
    )

    // readSDKManifest's schema pins navigationType to z.literal('flat') for manifest.<sdk>.json
    // files — a "sectioned" SDK manifest must fail to parse with the same error shape a malformed
    // main manifest gets, not silently succeed or throw something unrelated.
    await expect(promise).rejects.toThrow('Failed to parse manifest:')
  })
})

describe('SDK variant-aware link hash validation', () => {
  test('warns when a linked heading only exists in an <If> branch for a different SDK than the one being rendered', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Hooks', href: '/docs/hooks' },
            { title: 'Clerk Object', href: '/docs/clerk-object' },
          ],
        }),
      },
      {
        path: './docs/_partials/use-clerk.mdx',
        content: `[Sign in](/docs/clerk-object#sign-in)`,
      },
      {
        path: './docs/hooks.mdx',
        content: `---
title: Hooks
description: Hooks docs
sdk: react
---

<Include src="_partials/use-clerk" />`,
      },
      {
        path: './docs/clerk-object.mdx',
        content: `---
title: Clerk Object
description: Clerk object reference
sdk: react, js-frontend
---

## Methods

<If sdk="js-frontend">
  ### Sign in

  Only for js-frontend.
</If>`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react', 'js-frontend'],
      }),
    )

    // The heading only renders for js-frontend, so the react variant of the linking
    // page points at an anchor that does not exist there.
    expect(output).toContain('warning Hash "sign-in" not found in the react variant of /docs/clerk-object')

    // The union check still passes (the heading does exist in some variant).
    expect(output).not.toContain('warning Hash "sign-in" not found in /docs/clerk-object')
  })

  test('warns only for the SDK variants where the linked heading is missing', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Guide', href: '/docs/guide' },
            { title: 'Reference', href: '/docs/reference' },
          ],
        }),
      },
      {
        path: './docs/guide.mdx',
        content: `---
title: Guide
description: Guide docs
sdk: react, js-frontend
---

[Sign in](/docs/reference#sign-in)`,
      },
      {
        path: './docs/reference.mdx',
        content: `---
title: Reference
description: Reference docs
sdk: react, js-frontend
---

<If sdk="js-frontend">
  ## Sign in
</If>`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react', 'js-frontend'],
      }),
    )

    expect(output).toContain('warning Hash "sign-in" not found in the react variant of /docs/reference')
    expect(output).not.toContain('warning Hash "sign-in" not found in the js-frontend variant of /docs/reference')
  })

  test('does not warn when the link itself only renders for the SDK that has the heading', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Guide', href: '/docs/guide' },
            { title: 'Reference', href: '/docs/reference' },
          ],
        }),
      },
      {
        path: './docs/guide.mdx',
        content: `---
title: Guide
description: Guide docs
sdk: react, js-frontend
---

<If sdk="js-frontend">
  [Sign in](/docs/reference#sign-in)
</If>`,
      },
      {
        path: './docs/reference.mdx',
        content: `---
title: Reference
description: Reference docs
sdk: react, js-frontend
---

<If sdk="js-frontend">
  ## Sign in
</If>`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react', 'js-frontend'],
      }),
    )

    // The link is scoped to js-frontend, where the heading exists, so the react
    // variant never renders this link and there is nothing to warn about.
    expect(output).toBe('')
  })

  test('does not warn for cross-SDK links (linked doc does not support the linking SDK)', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Guide', href: '/docs/guide' },
            { title: 'Reference', href: '/docs/reference' },
          ],
        }),
      },
      {
        path: './docs/guide.mdx',
        content: `---
title: Guide
description: Guide docs
sdk: react
---

[Sign in](/docs/reference#sign-in)`,
      },
      {
        path: './docs/reference.mdx',
        content: `---
title: Reference
description: Reference docs
sdk: js-frontend
---

<If sdk="js-frontend">
  ## Sign in
</If>`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react', 'js-frontend'],
      }),
    )

    // The react page renders this link as an <SDKLink /> into the js-frontend
    // variant, where the heading exists.
    expect(output).toBe('')
  })

  test('warns when the linked heading is hidden from the rendering SDK via notSdk', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Guide', href: '/docs/guide' },
            { title: 'Reference', href: '/docs/reference' },
          ],
        }),
      },
      {
        path: './docs/guide.mdx',
        content: `---
title: Guide
description: Guide docs
sdk: react
---

[Sign in](/docs/reference#sign-in)`,
      },
      {
        path: './docs/reference.mdx',
        content: `---
title: Reference
description: Reference docs
sdk: react, js-frontend
---

<If notSdk="react">
  ## Sign in
</If>`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react', 'js-frontend'],
      }),
    )

    expect(output).toContain('warning Hash "sign-in" not found in the react variant of /docs/reference')
  })

  test('validates against a distinct SDK variant file (doc.<sdk>.mdx) instead of the generic doc', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'React Guide', href: '/docs/react-guide' },
            { title: 'Nextjs Guide', href: '/docs/nextjs-guide' },
            { title: 'Reference', href: '/docs/reference' },
          ],
        }),
      },
      {
        path: './docs/react-guide.mdx',
        content: `---
title: React Guide
description: React guide docs
sdk: react
---

[Generic](/docs/reference#generic-heading)
[React](/docs/reference#react-heading)`,
      },
      {
        path: './docs/nextjs-guide.mdx',
        content: `---
title: Nextjs Guide
description: Nextjs guide docs
sdk: nextjs
---

[Generic](/docs/reference#generic-heading)`,
      },
      {
        path: './docs/reference.mdx',
        content: `---
title: Reference
description: Reference docs
sdk: nextjs
---

## Generic Heading`,
      },
      {
        path: './docs/reference.react.mdx',
        content: `---
title: Reference for React
description: React reference docs
sdk: react
---

## React Heading`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react', 'nextjs'],
      }),
    )

    // The react variant file replaces the generic content entirely, so the generic
    // heading does not exist for react readers, and vice versa holds for nextjs.
    expect(output).toContain('warning Hash "generic-heading" not found in the react variant of /docs/reference')
    expect(output).not.toContain('warning Hash "react-heading" not found in the react variant of /docs/reference')
    expect(output).not.toContain('warning Hash "generic-heading" not found in the nextjs variant of /docs/reference')
  })

  test('resolves duplicate heading text across <If> branches with per-variant slug counters', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Guide', href: '/docs/guide' },
            { title: 'Reference', href: '/docs/reference' },
          ],
        }),
      },
      {
        path: './docs/guide.mdx',
        content: `---
title: Guide
description: Guide docs
sdk: react, js-frontend
---

[Setup](/docs/reference#setup)`,
      },
      {
        path: './docs/reference.mdx',
        content: `---
title: Reference
description: Reference docs
sdk: react, js-frontend
---

<If sdk="react">
  ## Setup
</If>

<If sdk="js-frontend">
  ## Setup
</If>`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react', 'js-frontend'],
      }),
    )

    // Each rendered variant has exactly one "Setup" heading, so its anchor is
    // "setup" in both variants even though the union pass sees "setup" and
    // "setup-1". Neither variant should warn.
    expect(output).toBe('')
  })

  test('warns when linking into an unscoped doc whose heading is <If>-gated to another SDK', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Guide', href: '/docs/guide' },
            { title: 'Reference', href: '/docs/reference' },
          ],
        }),
      },
      {
        path: './docs/guide.mdx',
        content: `---
title: Guide
description: Guide docs
sdk: react
---

[Sign in](/docs/reference#sign-in)`,
      },
      {
        path: './docs/reference.mdx',
        content: `---
title: Reference
description: Reference docs
---

## Overview

<If sdk="js-frontend">
  ## Sign in
</If>`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react', 'js-frontend'],
      }),
    )

    // The linked doc renders for every SDK, but a react reader has the heading
    // filtered out client-side.
    expect(output).toContain('warning Hash "sign-in" not found in the react variant of /docs/reference')
  })

  test('warns when an unscoped page links to an anchor missing from some SDK variants of the target', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Guide', href: '/docs/guide' },
            { title: 'Reference', href: '/docs/reference' },
          ],
        }),
      },
      {
        path: './docs/guide.mdx',
        content: `---
title: Guide
description: Guide docs
---

[Sign in](/docs/reference#sign-in)`,
      },
      {
        path: './docs/reference.mdx',
        content: `---
title: Reference
description: Reference docs
sdk: react, js-frontend
---

<If sdk="js-frontend">
  ## Sign in
</If>`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react', 'js-frontend'],
      }),
    )

    // The unscoped page renders for every SDK, so a react reader follows this
    // link into the react variant, where the heading is filtered out.
    expect(output).toContain('warning Hash "sign-in" not found in the react variant of /docs/reference')
    expect(output).not.toContain('warning Hash "sign-in" not found in the js-frontend variant of /docs/reference')
  })

  test('does not warn when an unscoped page gates the link to the SDK that has the heading', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Guide', href: '/docs/guide' },
            { title: 'Reference', href: '/docs/reference' },
          ],
        }),
      },
      {
        path: './docs/guide.mdx',
        content: `---
title: Guide
description: Guide docs
---

<If sdk="js-frontend">
  [Sign in](/docs/reference#sign-in)
</If>`,
      },
      {
        path: './docs/reference.mdx',
        content: `---
title: Reference
description: Reference docs
sdk: react, js-frontend
---

<If sdk="js-frontend">
  ## Sign in
</If>`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react', 'js-frontend'],
      }),
    )

    expect(output).toBe('')
  })

  test('warns when a code-block URL points to an anchor missing from the rendering SDK variant', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Guide', href: '/docs/guide' },
            { title: 'Reference', href: '/docs/reference' },
          ],
        }),
      },
      {
        path: './docs/guide.mdx',
        content: `---
title: Guide
description: Guide docs
sdk: react, js-frontend
---

\`\`\`js
// See https://clerk.com/docs/reference#sign-in for details
const clerk = useClerk()
\`\`\``,
      },
      {
        path: './docs/reference.mdx',
        content: `---
title: Reference
description: Reference docs
sdk: react, js-frontend
---

<If sdk="js-frontend">
  ## Sign in
</If>`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react', 'js-frontend'],
      }),
    )

    expect(output).toContain('warning Hash "sign-in" not found in the react variant of /docs/reference')
    expect(output).not.toContain('warning Hash "sign-in" not found in the js-frontend variant of /docs/reference')
  })

  test('does not warn for a code-block URL inside an <If> gated to the SDK that has the anchor', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Guide', href: '/docs/guide' },
            { title: 'Reference', href: '/docs/reference' },
          ],
        }),
      },
      {
        path: './docs/guide.mdx',
        content: `---
title: Guide
description: Guide docs
sdk: react, js-frontend
---

<If sdk="js-frontend">
  \`\`\`js
  // See https://clerk.com/docs/reference#sign-in for details
  const clerk = window.Clerk
  \`\`\`
</If>`,
      },
      {
        path: './docs/reference.mdx',
        content: `---
title: Reference
description: Reference docs
sdk: react, js-frontend
---

<If sdk="js-frontend">
  ## Sign in
</If>`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react', 'js-frontend'],
      }),
    )

    expect(output).toBe('')
  })

  test('link-hash-not-found-for-sdk can be suppressed via ignoreWarnings', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [
            { title: 'Guide', href: '/docs/guide' },
            { title: 'Reference', href: '/docs/reference' },
          ],
        }),
      },
      {
        path: './docs/guide.mdx',
        content: `---
title: Guide
description: Guide docs
sdk: react
---

[Sign in](/docs/reference#sign-in)`,
      },
      {
        path: './docs/reference.mdx',
        content: `---
title: Reference
description: Reference docs
sdk: react, js-frontend
---

<If sdk="js-frontend">
  ## Sign in
</If>`,
      },
    ])

    const output = await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react', 'js-frontend'],
        ignoreWarnings: {
          ...baseConfig.ignoreWarnings,
          docs: {
            'guide.mdx': ['link-hash-not-found-for-sdk'],
          },
        },
      }),
    )

    expect(output).not.toContain('link-hash-not-found-for-sdk')
    expect(output).not.toContain('warning Hash "sign-in" not found in the react variant of /docs/reference')
  })
})

describe('Prompt validation', () => {
  const promptsConfig = { inputPath: '../prompts', outputPath: '_prompts' }

  test('Fails the build when a <Prompt /> inside a partial is missing a required prop', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Simple Test', href: '/docs/simple-test' }],
        }),
      },
      { path: './prompts/test-prompt.md', content: '# Test Prompt' },
      {
        path: './docs/_partials/prompt-partial.mdx',
        content: `<Prompt src="prompts/test-prompt.md" title="Test" output="inline" />`,
      },
      {
        path: './docs/simple-test.mdx',
        content: `---
title: Simple Test
description: Test page
---

<Include src="_partials/prompt-partial" />`,
      },
    ])

    const promise = build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
        prompts: promptsConfig,
      }),
    )

    await expect(promise).rejects.toThrow('<Prompt /> requires "variant"')
  })

  test('A valid <Prompt /> inside a partial builds and gets its src rewritten in the page output', async () => {
    const { tempDir, readFile } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Simple Test', href: '/docs/simple-test' }],
        }),
      },
      { path: './prompts/test-prompt.md', content: '# Test Prompt' },
      {
        path: './docs/_partials/prompt-partial.mdx',
        content: `<Prompt variant="banner" src="prompts/test-prompt.md" title="Test" output="inline" />`,
      },
      {
        path: './docs/simple-test.mdx',
        content: `---
title: Simple Test
description: Test page
---

<Include src="_partials/prompt-partial" />`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
        prompts: promptsConfig,
      }),
    )

    expect(await readFile('./dist/simple-test.mdx')).toContain('_prompts/test-prompt.md')
  })

  test('Fails the build when a <Prompt /> names a framework clerk init does not accept', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Simple Test', href: '/docs/simple-test' }],
        }),
      },
      { path: './prompts/test-prompt.md', content: '# Test Prompt' },
      {
        path: './docs/simple-test.mdx',
        content: `---
title: Simple Test
description: Test page
---

<Prompt variant="card" src="prompts/test-prompt.md" title="Test" output="replace" framework="tanstack-react-start" />`,
      },
    ])

    const promise = build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
        prompts: promptsConfig,
      }),
    )

    await expect(promise).rejects.toThrow('<Prompt /> prop "framework" has invalid value "tanstack-react-start"')
  })

  test('A <Prompt /> with a framework clerk init accepts builds', async () => {
    const { tempDir, readFile } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Simple Test', href: '/docs/simple-test' }],
        }),
      },
      { path: './prompts/test-prompt.md', content: '# Test Prompt' },
      {
        path: './docs/simple-test.mdx',
        content: `---
title: Simple Test
description: Test page
---

<Prompt variant="card" src="prompts/test-prompt.md" title="Test" output="replace" framework="tanstack-start" />`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
        prompts: promptsConfig,
      }),
    )

    expect(await readFile('./dist/simple-test.mdx')).toContain('framework="tanstack-start"')
  })

  test('Fails the build when a page declares more than one output="replace" prompt', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Simple Test', href: '/docs/simple-test' }],
        }),
      },
      { path: './prompts/test-prompt.md', content: '# Test Prompt' },
      {
        path: './docs/simple-test.mdx',
        content: `---
title: Simple Test
description: Test page
---

<Prompt variant="card" src="prompts/test-prompt.md" title="One" output="replace" />

<Prompt variant="card" src="prompts/test-prompt.md" title="Two" output="replace" />`,
      },
    ])

    const promise = build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
        prompts: promptsConfig,
      }),
    )

    await expect(promise).rejects.toThrow('Only one <Prompt')
  })
})

describe('Prompt validation on the composed page tree', () => {
  const promptsConfig = { inputPath: '../prompts', outputPath: '_prompts' }

  test('Fails the build when two partials each contribute a replace prompt to one page', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Simple Test', href: '/docs/simple-test' }],
        }),
      },
      { path: './prompts/test-prompt.md', content: '# Test Prompt' },
      {
        path: './docs/_partials/replace-one.mdx',
        content: `<Prompt variant="card" src="prompts/test-prompt.md" title="One" output="replace" />`,
      },
      {
        path: './docs/_partials/replace-two.mdx',
        content: `<Prompt variant="card" src="prompts/test-prompt.md" title="Two" output="replace" />`,
      },
      {
        path: './docs/simple-test.mdx',
        content: `---
title: Simple Test
description: Test page
---

<Include src="_partials/replace-one" />

<Include src="_partials/replace-two" />`,
      },
    ])

    const promise = build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
        prompts: promptsConfig,
      }),
    )

    await expect(promise).rejects.toThrow('Only one <Prompt')
  })

  test('A page-level <ManualSteps> is satisfied by a replace prompt that arrives via a partial', async () => {
    const { tempDir, readFile } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Simple Test', href: '/docs/simple-test' }],
        }),
      },
      { path: './prompts/test-prompt.md', content: '# Test Prompt' },
      {
        path: './docs/_partials/replace-prompt.mdx',
        content: `<Prompt variant="card" src="prompts/test-prompt.md" title="Test" output="replace" />`,
      },
      {
        path: './docs/simple-test.mdx',
        content: `---
title: Simple Test
description: Test page
---

<Include src="_partials/replace-prompt" />

<ManualSteps>
  ## Step one

  Content.
</ManualSteps>`,
      },
    ])

    await build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
        prompts: promptsConfig,
      }),
    )

    expect(await readFile('./dist/simple-test.mdx')).toContain('_prompts/test-prompt.md')
  })
})

describe('ManualSteps validation', () => {
  test('Fails the build when a page has two <ManualSteps> blocks', async () => {
    const { tempDir } = await createTempFiles([
      {
        path: './docs/manifest.json',
        content: JSON.stringify({
          navigationType: 'flat',
          navigation: [{ title: 'Simple Test', href: '/docs/simple-test' }],
        }),
      },
      { path: './prompts/test-prompt.md', content: '# Test Prompt' },
      {
        path: './docs/simple-test.mdx',
        content: `---
title: Simple Test
description: Test page
---

<Prompt variant="card" src="prompts/test-prompt.md" title="Test" output="replace" />

<ManualSteps>
  ## Step one

  Content.
</ManualSteps>

<ManualSteps>
  ## Step two

  More content.
</ManualSteps>`,
      },
    ])

    const promise = build(
      await createConfig({
        ...baseConfig,
        basePath: tempDir,
        validSdks: ['react'],
        prompts: { inputPath: '../prompts', outputPath: '_prompts' },
      }),
    )

    await expect(promise).rejects.toThrow('Only one <ManualSteps>')
  })
})
