import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

test('keeps the main-thread GA4 data layer off the Partytown bridge', async () => {
  const config = await readFile(
    new URL('./astro.config.mjs', import.meta.url),
    'utf8',
  )

  assert.doesNotMatch(config, /forward:\s*\[[^\]]*['"]dataLayer\.push['"]/)
})

test('the guarded form action has a static target ahead of Netlify SSR', async () => {
  // Netlify Pretty URLs maps /forms/submit to forms/submit.html.
  const target = await readFile(
    new URL('./public/forms/submit.html', import.meta.url),
    'utf8',
  )
  assert.match(target, /name="robots" content="noindex/)
  assert.doesNotMatch(target, /<form\b/i)

  for (const component of ['FormBuilder', 'RequestForm', 'AccessibilityForm']) {
    const source = await readFile(
      new URL(`./src/components/${component}.astro`, import.meta.url),
      'utf8',
    )
    assert.match(source, /action="\/forms\/submit"/)
    assert.match(source, /fetch\(['"]\/forms\/submit['"]/)
    assert.match(source, /data-netlify="true"/)
  }
})
