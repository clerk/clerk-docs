import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { PROMPT_FRAMEWORKS, withFrameworkHint } from '../../../src/lib/prompt-framework'
import { checkPromptInvariants, validatePromptInvariants, type Prompt } from './prompts'

const routableDocsHrefs = ['/docs/nextjs/getting-started/quickstart']
const shellCommandSeparators = ['&&', '||', ';', '&', '|']

function prompt(content: string, name = 'example.md'): Prompt {
  return { filePath: `prompts/${name}`, name, content }
}

function codeFence(content: string, info = 'bash') {
  return ['```' + info, content, '```'].join('\n')
}

function replaceOnce(original: Prompt, before: string, after: string): Prompt {
  expect(original.content).toContain(before)
  return { ...original, content: original.content.replace(before, after) }
}

const nextjsPrompt = prompt(
  readFileSync(new URL('../../prompts/nextjs-quickstart.md', import.meta.url), 'utf8'),
  'nextjs-quickstart.md',
)
const sharedPrompt = prompt(
  readFileSync(new URL('../../prompts/cli-setup.md', import.meta.url), 'utf8'),
  'cli-setup.md',
)
const currentPromptHrefs = [nextjsPrompt.content, sharedPrompt.content].flatMap((content) =>
  [...content.matchAll(/https:\/\/clerk\.com(\/docs\/[^\s`|)>]+\/getting-started\/quickstart)\.md/g)].map(
    ([, href]) => href,
  ),
)
const runnerExamples = [
  'npx -y clerk@latest',
  'pnpm dlx clerk@latest',
  'bunx clerk@latest',
  'yarn dlx clerk@latest',
].join(', ')
const nextjsSetup = prompt(
  [
    runnerExamples,
    codeFence('npx -y clerk@latest init'),
    codeFence('npx -y clerk@latest init --app <application_id>'),
    codeFence('npx -y clerk@latest init --framework <framework> --pm <package-manager>'),
  ].join('\n'),
  'nextjs-quickstart.md',
)
const sharedSetup = prompt(
  [
    runnerExamples,
    codeFence('npx -y clerk@latest init'),
    codeFence('npx -y clerk@latest init --framework <framework> --pm <package-manager>'),
  ].join('\n'),
  'cli-setup.md',
)

describe('Next.js setup prompt drift', () => {
  it('accepts the current dedicated and generated prompts, including intentional Next.js flags', () => {
    expect(() => validatePromptInvariants([nextjsPrompt, sharedPrompt], currentPromptHrefs)).not.toThrow()
  })

  it('accepts matching commands without requiring particular safety prose', () => {
    expect(() => validatePromptInvariants([nextjsSetup, sharedSetup], [])).not.toThrow()
  })

  it('rejects a dedicated command that is absent from the generated prompt', () => {
    const changed = { ...nextjsSetup, content: `${nextjsSetup.content}\n\`npx -y clerk@latest unknown\`` }
    expect(() => validatePromptInvariants([changed, sharedSetup], [])).toThrow(
      'not covered by the generated setup prompt',
    )
  })

  it('rejects unrequested --no-skills on Next.js init', () => {
    const changed = {
      ...nextjsSetup,
      content: `${nextjsSetup.content}\n${codeFence('npx -y clerk@latest init --no-skills')}`,
    }
    expect(() => validatePromptInvariants([changed, sharedSetup], [])).toThrow(
      'Clerk init flag is not part of the shared Next.js setup path',
    )
  })

  it('rejects removal of the canonical plain init command', () => {
    const changed = replaceOnce(sharedSetup, codeFence('npx -y clerk@latest init'), '')
    expect(() => validatePromptInvariants([nextjsSetup, changed], [])).toThrow(
      'setup must keep plain clerk init as the default path',
    )
  })

  it('rejects removal of the dedicated plain init command while other init forms remain', () => {
    const changed = replaceOnce(
      nextjsSetup,
      codeFence('npx -y clerk@latest init'),
      codeFence('npx -y clerk@latest init --app app_123'),
    )
    expect(() => validatePromptInvariants([changed, sharedSetup], [])).toThrow(
      'setup must keep plain clerk init as the default path',
    )
  })

  it('requires the shared prompt to document framework and package-manager flags used by Next.js', () => {
    const changed = replaceOnce(
      sharedSetup,
      codeFence('npx -y clerk@latest init --framework <framework> --pm <package-manager>'),
      '',
    )
    expect(() => validatePromptInvariants([nextjsSetup, changed], [])).toThrow(
      'the generated setup prompt no longer documents init --framework and --pm',
    )
  })

  it.each([
    { original: nextjsSetup, other: sharedSetup },
    { original: sharedSetup, other: nextjsSetup },
  ])('rejects removal of a package runner from $original.name', ({ original, other }) => {
    const changed = replaceOnce(original, 'pnpm dlx clerk@latest', '')
    expect(() => validatePromptInvariants([changed, other], [])).toThrow(
      'document the versioned CLI and project package runners',
    )
  })

  it.each([
    { original: nextjsSetup, other: sharedSetup },
    { original: sharedSetup, other: nextjsSetup },
  ])('rejects mandatory login before init in $original.name', ({ original, other }) => {
    const changed = {
      ...original,
      content: `## Sign in\n${codeFence('npx -y clerk@latest auth login')}\n${original.content}`,
    }
    expect(() => validatePromptInvariants([changed, other], [])).toThrow(
      'do not require Clerk authentication before initialization',
    )
  })
})

describe('validatePromptInvariants', () => {
  it.each(['ios', 'android'])('keeps the shared command checks on the %s prompt', (sdk) => {
    const name = `${sdk}-quickstart.md`
    const nativePrompt = prompt(readFileSync(new URL(`../../prompts/${name}`, import.meta.url), 'utf8'), name)
    const hrefs = [
      ...nativePrompt.content.matchAll(/https:\/\/clerk\.com(\/docs\/[^\s`|)>]+\/getting-started\/quickstart)\.md/g),
    ].map(([, href]) => href)
    expect(checkPromptInvariants([nativePrompt], hrefs)).toEqual([])

    const unsafePrompt = {
      ...nativePrompt,
      content: `${nativePrompt.content}\n${codeFence('clerk init')}\n\`npm install -g clerk\``,
    }
    const messages = checkPromptInvariants([unsafePrompt], hrefs).flatMap((file) =>
      file.messages.map(({ message }) => message),
    )
    expect(messages).toContain('use a package runner with clerk@latest instead of `clerk init`')
    expect(messages).toContain('do not install the Clerk CLI globally')
  })

  it('accepts current package-runner, setup, and quickstart forms', () => {
    expect(() =>
      validatePromptInvariants(
        [
          prompt(
            'Supported frameworks default to accountless setup.\n```bash\nnpx clerk@latest init\n```\nThen `npx clerk@latest auth login`.\nhttps://clerk.com/docs/nextjs/getting-started/quickstart.md',
            'nextjs-quickstart.md',
          ),
        ],
        routableDocsHrefs,
      ),
    ).not.toThrow()
  })

  it('leaves accountless wording to the prompt style guide', () => {
    expect(() =>
      validatePromptInvariants(
        [
          prompt(
            '# Accountless setup always provisions an app\nAccountless setup always provisions an app.',
            'react.md',
          ),
        ],
        [],
      ),
    ).not.toThrow()
  })

  it.each(['npm install -g clerk', 'npm install clerk -g', 'pnpm add --global clerk', 'pnpm add clerk --global'])(
    'rejects global CLI installation: %s',
    (command) => {
      expect(() => validatePromptInvariants([prompt(`\`${command}\``)], [])).toThrow('globally')
    },
  )

  it('rejects global CLI installation in prose', () => {
    expect(() => validatePromptInvariants([prompt('Install it with npm install -g clerk if needed.')], [])).toThrow(
      'globally',
    )
  })

  it('rejects bare and unversioned CLI commands', () => {
    expect(() => validatePromptInvariants([prompt(codeFence('clerk init'))], [])).toThrow('package runner')
    expect(() => validatePromptInvariants([prompt(codeFence('clerk init', ''))], [])).toThrow('package runner')
    expect(() => validatePromptInvariants([prompt(codeFence('$ clerk init'))], [])).toThrow('package runner')
    expect(() => validatePromptInvariants([prompt(codeFence('clerk@latest init'))], [])).toThrow('package runner')
    expect(() => validatePromptInvariants([prompt('Run `npx clerk init`.')], [])).toThrow('clerk@latest')
  })

  it.each(['```console\nclerk auth login\n```', "```bash {{ filename: 'terminal' }}\nclerk init\n```"])(
    'rejects bare commands in any fenced code block: %s',
    (content) => {
      expect(() => validatePromptInvariants([prompt(content)], [])).toThrow('package runner')
    },
  )

  it.each(shellCommandSeparators)('rejects bare commands chained with %s after a valid command', (separator) => {
    expect(() =>
      validatePromptInvariants([prompt(codeFence(`npx clerk@latest init ${separator} clerk doctor`))], []),
    ).toThrow('package runner')
  })

  it('reports the correct line for repeated invalid commands', () => {
    expect(() => validatePromptInvariants([prompt(codeFence('clerk init\n\nclerk init'))], [])).toThrow(
      'prompts/example.md:4',
    )
  })

  it('returns formatted fatal messages for the docs build reporter', () => {
    const [vfile] = checkPromptInvariants([prompt(codeFence('clerk@latest init'))], [])

    expect(vfile.path).toBe('prompts/example.md')
    expect(vfile.messages[0]).toMatchObject({
      fatal: true,
      line: 2,
      column: 1,
      message: 'use a package runner with clerk@latest instead of `clerk@latest init`',
    })
  })

  it('accepts optional sign-in before init for an existing application', () => {
    expect(() =>
      validatePromptInvariants(
        [
          prompt(
            '## Step 1: Sign in (optional)\n```bash\nnpx clerk@latest auth login\n```\n## Step 2: Initialize\n```bash\nnpx clerk@latest init --app app_123\n```',
            'nextjs-quickstart.md',
          ),
        ],
        [],
      ),
    ).not.toThrow()
  })

  it('accepts optional sign-in under a subheading of an optional step', () => {
    expect(() =>
      validatePromptInvariants(
        [
          prompt(
            '## Step 1: Sign in (optional)\n### Run the login\n```bash\nnpx clerk@latest auth login\n```\n## Step 2: Initialize\n```bash\nnpx clerk@latest init\n```',
            'nextjs-quickstart.md',
          ),
        ],
        [],
      ),
    ).not.toThrow()
  })

  it('ignores optional headings inside blockquotes', () => {
    expect(() =>
      validatePromptInvariants(
        [
          prompt(
            '## Step 1: Sign in\n> ## Example (optional)\n\n```bash\nnpx clerk@latest auth login\n```\n## Step 2: Initialize\n```bash\nnpx clerk@latest init\n```',
            'nextjs-quickstart.md',
          ),
        ],
        [],
      ),
    ).toThrow('do not require Clerk authentication before initialization')
  })

  it('does not let body prose make pre-init login optional', () => {
    expect(() =>
      validatePromptInvariants(
        [
          prompt(
            '## Step 1: Sign in\nOnly sign in if the user wants an existing application. This is optional.\n```bash\nnpx clerk@latest auth login\n```\n## Step 2: Initialize\n```bash\nnpx clerk@latest init\n```',
            'nextjs-quickstart.md',
          ),
        ],
        [],
      ),
    ).toThrow('do not require Clerk authentication before initialization')
  })

  it('rejects mandatory sign-in under a heading before the first Step', () => {
    expect(() =>
      validatePromptInvariants(
        [
          prompt(
            '# Set up Clerk\n## Authenticate\n```bash\nnpx clerk@latest auth login\n```\n## Step 1: Initialize\n```bash\nnpx clerk@latest init\n```',
            'nextjs-quickstart.md',
          ),
        ],
        [],
      ),
    ).toThrow('do not require Clerk authentication before initialization')
  })

  it.each(shellCommandSeparators)('rejects mandatory sign-in chained with %s before initialization', (separator) => {
    expect(() =>
      validatePromptInvariants(
        [
          prompt(
            `## Authenticate\n${codeFence(`npx clerk@latest auth login ${separator} npx clerk@latest init`)}`,
            'nextjs-quickstart.md',
          ),
        ],
        [],
      ),
    ).toThrow('do not require Clerk authentication before initialization')
  })

  it('requires setup prompts to include an initialization fence', () => {
    expect(() =>
      validatePromptInvariants([prompt('Run `npx clerk@latest init` to set up Clerk.', 'nextjs-quickstart.md')], []),
    ).toThrow('include Clerk initialization')
  })

  it('requires generated cli-setup to include an initialization fence', () => {
    expect(() => validatePromptInvariants([prompt('# Generated setup prompt', 'cli-setup.md')], [])).toThrow(
      'include Clerk initialization',
    )
  })

  it('rejects required login before init in generated cli-setup', () => {
    expect(() =>
      validatePromptInvariants(
        [
          prompt(
            '## Sign in\n```bash\nnpx -y clerk@latest auth login\n```\n## Initialize\n```bash\nnpx -y clerk@latest init\n```',
            'cli-setup.md',
          ),
        ],
        [],
      ),
    ).toThrow('do not require Clerk authentication before initialization')
  })

  it('accepts optional login before init in generated cli-setup', () => {
    expect(() =>
      validatePromptInvariants(
        [
          prompt(
            '## Use an existing app (optional)\n```bash\nnpx -y clerk@latest auth login\n```\n## Initialize\n```bash\nnpx -y clerk@latest init\n```',
            'cli-setup.md',
          ),
        ],
        [],
      ),
    ).not.toThrow()
  })

  // The app appends this paragraph to cli-setup.md on framework quickstarts, so its
  // command has to pass the same checks as the file it's appended to.
  it.each(Object.keys(PROMPT_FRAMEWORKS))('accepts the %s framework paragraph', (framework) => {
    const content = withFrameworkHint(`## Initialize\n${codeFence('npx -y clerk@latest init')}`, framework)
    expect(content).toContain(`clerk@latest init --framework ${framework}`)
    expect(() => validatePromptInvariants([prompt(content, 'cli-setup.md')], [])).not.toThrow()
  })

  it.each(['initialize', 'init-extra'])('does not treat %s as the init command', (subcommand) => {
    expect(() =>
      validatePromptInvariants([prompt(codeFence(`npx clerk@latest ${subcommand}`), 'nextjs-quickstart.md')], []),
    ).toThrow('include Clerk initialization')
  })

  it.each(['logins', 'login-extra'])('does not treat auth %s as the login command', (subcommand) => {
    expect(() =>
      validatePromptInvariants(
        [
          prompt(
            [
              codeFence(`npx clerk@latest auth ${subcommand}`),
              '## Step 1: Initialize',
              codeFence('npx clerk@latest init'),
            ].join('\n'),
            'nextjs-quickstart.md',
          ),
        ],
        [],
      ),
    ).not.toThrow()
  })

  it('rejects non-md and unroutable framework quickstart links', () => {
    expect(() =>
      validatePromptInvariants([prompt('https://clerk.com/docs/nextjs/getting-started/quickstart')], routableDocsHrefs),
    ).toThrow('end in .md')
    expect(() =>
      validatePromptInvariants(
        [prompt('https://clerk.com/docs/react/getting-started/quickstart.md')],
        routableDocsHrefs,
      ),
    ).toThrow('does not resolve')
  })

  it.each(['#install-clerk', '?manual=1'])('accepts a quickstart .md URL with %s', (suffix) => {
    expect(() =>
      validatePromptInvariants(
        [prompt(`https://clerk.com/docs/nextjs/getting-started/quickstart.md${suffix}`)],
        routableDocsHrefs,
      ),
    ).not.toThrow()
  })

  it('accepts an inline-code quickstart URL without capturing the closing backtick', () => {
    expect(() =>
      validatePromptInvariants(
        [prompt('Use `https://clerk.com/docs/nextjs/getting-started/quickstart.md`.')],
        routableDocsHrefs,
      ),
    ).not.toThrow()
  })

  it('validates quickstart URLs inside fenced code blocks', () => {
    expect(() =>
      validatePromptInvariants(
        [prompt('```text\nhttps://clerk.com/docs/react/getting-started/quickstart.md\n```')],
        routableDocsHrefs,
      ),
    ).toThrow('does not resolve')
  })

  it.each(['.mdx', '.md-old'])('rejects a quickstart URL ending in %s', (suffix) => {
    expect(() =>
      validatePromptInvariants(
        [prompt(`https://clerk.com/docs/nextjs/getting-started/quickstart${suffix}`)],
        routableDocsHrefs,
      ),
    ).toThrow('end in .md')
  })
})
