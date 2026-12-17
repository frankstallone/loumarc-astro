import { readFile } from 'node:fs/promises'
import { setTimeout as sleep } from 'node:timers/promises'

const project = 'loumarc-signs'
const siteId = '7622e9a9-a159-4057-becd-8c914fdbd01e'
const deploys = `https://api.netlify.com/api/v1/sites/${siteId}/deploys?per_page=50`
const target = new URL('../../astro/public/forms/submit.html', import.meta.url)

async function get(url) {
  const response = await fetch(url, {
    redirect: 'manual',
    signal: AbortSignal.timeout(15_000),
    headers: { 'cache-control': 'no-cache' },
  })
  if (response.status !== 200) {
    throw new Error(`GET ${url} returned HTTP ${response.status}, expected 200`)
  }
  return response
}

async function waitForPreview(pr, sha) {
  const deadline = Date.now() + 10 * 60_000
  let state = 'no matching preview'
  while (Date.now() < deadline) {
    // Netlify lists newest first. Ignore branch deploys and older PR commits.
    const deployments = await (await get(deploys)).json()
    const preview = deployments.find(
      (d) =>
        d.context === 'deploy-preview' &&
        d.review_id === pr &&
        d.commit_ref === sha,
    )
    if (preview) {
      const { id, site_id, name } = preview
      if (
        site_id !== siteId ||
        name !== project ||
        !/^[0-9a-f]{24}$/.test(id)
      ) {
        throw new Error('Unexpected Netlify project or deploy ID')
      }
      state = preview.state
      if (state === 'ready') {
        // deploy_ssl_url can point at a moving PR alias.
        return `https://${id}--${project}.netlify.app/forms/submit`
      }
      if (
        ['error', 'failed', 'canceled', 'skipped', 'rejected'].includes(state)
      ) {
        throw new Error(`Netlify deploy ${id} ended in state ${state}`)
      }
    }
    await sleep(10_000)
  }
  throw new Error(`Timed out waiting for PR #${pr} at ${sha} (${state})`)
}

async function check(pr, sha) {
  if (!/^[1-9][0-9]*$/.test(pr) || !/^[0-9a-f]{40}$/.test(sha)) {
    throw new Error('Usage: node check-form-route.mjs <PR number> <head SHA>')
  }
  // Astro copies public/ verbatim. CI checks out the same SHA as the preview.
  const expected = await readFile(target)
  if (!/<!doctype html>/i.test(expected.toString())) {
    throw new Error(
      'Expected an HTML document in astro/public/forms/submit.html',
    )
  }
  console.log(`Waiting for ${project} preview of PR #${pr} at ${sha}`)
  const url = await waitForPreview(Number(pr), sha)
  const response = await get(url)
  if (!/^text\/html\b/i.test(response.headers.get('content-type') ?? '')) {
    throw new Error(`Expected HTML at ${url}`)
  }
  if (!expected.equals(Buffer.from(await response.arrayBuffer()))) {
    throw new Error(
      `Body at ${url} differs from astro/public/forms/submit.html`,
    )
  }
  console.log(`Verified ${url} (HTTP 200, ${expected.length} matching bytes)`)
}

check(...process.argv.slice(2)).catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})
