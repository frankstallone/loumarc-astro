import assert from 'node:assert/strict'
import test from 'node:test'

const page = await fetch(process.argv[2] ?? 'http://localhost:8888')
assert.equal(page.status, 200, 'Preview homepage must return HTTP 200')
const html = await page.text()
const hero = html.match(
  /<figure\b[^>]*\bdata-hero-lighting\b[^>]*>[\s\S]*?<\/figure>/,
)?.[0]
assert.ok(hero, 'Preview homepage must contain the lighting hero')

function assetUrl(path) {
  return new URL(path.replace(/&(?:amp|#38);/g, '&'), page.url)
}

test('the responsive daylight photo serves image data', async () => {
  const sources = [
    ...hero.matchAll(/<(?:source|img)\b[^>]*\bsrcset="([^"]+)"/g),
  ]
  const fallback = hero.match(/<img\b[^>]*\bsrc="([^"]+)"/)?.[1]
  assert.ok(
    sources.length && fallback,
    'Expected responsive sources and a fallback image',
  )
  const paths = new Set([fallback])
  for (const [, srcset] of sources) {
    for (const candidate of srcset.split(',')) {
      paths.add(candidate.trim().split(/\s+/)[0])
    }
  }
  for (const path of paths) {
    const url = assetUrl(path)
    const response = await fetch(url)
    assert.equal(response.status, 200, url.href)
    assert.match(
      response.headers.get('content-type') ?? '',
      /^image\//,
      url.href,
    )
    const data = Buffer.from(await response.arrayBuffer())
    assert.ok(data.length > 0, url.href)
    assert.doesNotMatch(data.subarray(0, 512).toString(), /^\s*</, url.href)
  }
})

test('both lighting videos support byte-range seeking', async () => {
  for (const size of ['small', 'wide']) {
    const path = hero.match(new RegExp(`\\bdata-${size}="([^"]+)"`))?.[1]
    assert.ok(path, `Expected a ${size} lighting video`)
    const url = assetUrl(path)
    const response = await fetch(url, { headers: { Range: 'bytes=0-10' } })
    assert.equal(response.status, 206, url.href)
    assert.match(
      response.headers.get('content-range') ?? '',
      /^bytes 0-10\/\d+$/,
      url.href,
    )
    assert.equal((await response.arrayBuffer()).byteLength, 11, url.href)
  }
})
