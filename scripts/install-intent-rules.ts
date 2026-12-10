import type { Rule } from 'algoliasearch'

// The title record is always position 0 (see generateRecordsFromDoc). Its objectID is stable
// across content edits, unlike the section records that follow it.
const CLERK_PLUGIN_TITLE_RECORD = 'main-0-/docs/guides/ai/plugin#main'

const PLUGIN = { objectID: CLERK_PLUGIN_TITLE_RECORD, url: '/docs/guides/ai/plugin' }
const CLI = { objectID: 'main-0-/docs/cli#main', url: '/docs/cli' }
const QUICKSTARTS = {
  objectID: 'main-0-/docs/getting-started/quickstart/overview#main',
  url: '/docs/getting-started/quickstart/overview',
}
const MCP_SERVER = {
  objectID: 'main-0-/docs/guides/ai/mcp/clerk-mcp-server#main',
  url: '/docs/guides/ai/mcp/clerk-mcp-server',
}

const CLERK_SETUP_RESULTS = [PLUGIN, CLI, QUICKSTARTS]
const AGENT_SETUP_RESULTS = [PLUGIN, CLI, MCP_SERVER]

// Exact queries apply to every Docs search surface. Leave "install" unpinned so an SDK-specific
// installation page can win, especially when the reader has selected an SDK.
export const INSTALL_INTENT_QUERIES = [
  { query: 'install clerk', results: CLERK_SETUP_RESULTS },
  { query: 'set up clerk', results: CLERK_SETUP_RESULTS },
  { query: 'setup clerk', results: CLERK_SETUP_RESULTS },
  { query: 'add clerk to my app', results: CLERK_SETUP_RESULTS },
  { query: 'agent setup', results: AGENT_SETUP_RESULTS },
  { query: 'setup agent', results: AGENT_SETUP_RESULTS },
  { query: 'set up agent', results: AGENT_SETUP_RESULTS },
] as const

export function installIntentRules(): Rule[] {
  return INSTALL_INTENT_QUERIES.map(({ query, results }) => ({
    objectID: `clerk-setup-${query.replaceAll(' ', '-')}`,
    conditions: [{ pattern: query, anchoring: 'is' }],
    consequence: {
      promote: results.map(({ objectID }, position) => ({ objectID, position })),
      filterPromotes: true,
    },
    description: `DOCS-12284: Clerk setup for exact query "${query}"`,
  }))
}
