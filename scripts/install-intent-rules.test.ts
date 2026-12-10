import { describe, expect, test } from 'vitest'
import { INSTALL_INTENT_QUERIES, installIntentRules } from './install-intent-rules'

describe('installIntentRules', () => {
  test('pins three setup results for the agreed exact queries on every search surface', () => {
    const rules = installIntentRules()
    expect(rules).toHaveLength(INSTALL_INTENT_QUERIES.length)
    expect(INSTALL_INTENT_QUERIES.map(({ query }) => query)).toEqual([
      'install clerk',
      'set up clerk',
      'setup clerk',
      'add clerk to my app',
      'agent setup',
      'setup agent',
      'set up agent',
    ])
    expect(rules.map((rule) => rule.conditions)).toEqual(
      INSTALL_INTENT_QUERIES.map(({ query }) => [{ pattern: query, anchoring: 'is' }]),
    )
    expect(rules.map((rule) => rule.consequence)).toEqual(
      INSTALL_INTENT_QUERIES.map(({ results }) => ({
        promote: results.map(({ objectID }, position) => ({ objectID, position })),
        filterPromotes: true,
      })),
    )
    expect(INSTALL_INTENT_QUERIES[0].results.map(({ url }) => url)).toEqual([
      '/docs/guides/ai/plugin',
      '/docs/cli',
      '/docs/getting-started/quickstart/overview',
    ])
    expect(INSTALL_INTENT_QUERIES[4].results.map(({ url }) => url)).toEqual([
      '/docs/guides/ai/plugin',
      '/docs/cli',
      '/docs/guides/ai/mcp/clerk-mcp-server',
    ])
    for (const { results } of INSTALL_INTENT_QUERIES) {
      for (const { objectID, url } of results) {
        expect(objectID).toBe(`main-0-${url}#main`)
      }
    }
    expect(new Set(rules.map((rule) => rule.objectID)).size).toBe(rules.length)
  })
})
