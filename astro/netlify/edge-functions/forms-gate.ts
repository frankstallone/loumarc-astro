import {
  checkRateLimit,
  createRateLimitResponse,
  getRequestSource,
  logRateLimitDecision,
  RATE_LIMIT_POLICIES,
} from '../functions/_shared/rate-limit.js'
import { logFormSpamEvent } from '../functions/_shared/spam-monitoring.js'

export default async (request: Request, context: any) => {
  try {
    const { pathname } = new URL(request.url)
    const requestSource = getRequestSource(request, context)
    const logGateEvent = (details: Record<string, unknown>) =>
      logFormSpamEvent({
        surface: 'forms-gate',
        method: request.method,
        path: pathname,
        source: requestSource,
        ...details,
      })

    if (request.method !== 'POST') {
      logGateEvent({
        action: 'forms-gate.bypass',
        result: 'passed-through',
        reason: 'non-post',
      })
      return context.next()
    }
    // Defensive: ensure this only processes /forms/* paths even if mis-mapped
    if (!pathname.startsWith('/forms/')) {
      logGateEvent({
        action: 'forms-gate.bypass',
        result: 'passed-through',
        reason: 'non-form-path',
      })
      return context.next()
    }

    const rateLimitResult = checkRateLimit({
      policy: RATE_LIMIT_POLICIES.formsSubmit,
      source: requestSource,
    })
    logRateLimitDecision(rateLimitResult, {
      method: request.method,
      path: pathname,
    })

    if (!rateLimitResult.allowed) {
      return createRateLimitResponse(rateLimitResult)
    }

    // Capture the raw body so we can both read it (for validation) and forward it
    const bodyBuffer = await request.arrayBuffer()
    const bodyBytes = new Uint8Array(bodyBuffer)

    const parseReq = new Request(request.url, {
      method: request.method,
      headers: request.headers,
      body: bodyBytes,
    })
    const forwardReq = new Request(request.url, {
      method: request.method,
      headers: request.headers,
      body: bodyBytes,
    })

    let formData: FormData
    try {
      formData = await parseReq.formData()
    } catch (_e) {
      logGateEvent({
        action: 'forms-gate.validation',
        result: 'failed',
        reason: 'validation-error',
        status: 400,
      })
      return new Response(
        JSON.stringify({ ok: false, error: 'Invalid form data' }),
        {
          status: 400,
          headers: { 'content-type': 'application/json' },
        },
      )
    }

    // Same-origin form submissions carry the page URL in Referer. This is an
    // untrusted spam signal, not authenticated ad attribution.
    let blockedCampaign = false
    const referer = request.headers.get('referer')
    if (referer) {
      try {
        blockedCampaign = new URL(referer).searchParams
          .getAll('gad_campaignid')
          .includes('23468912534')
      } catch (_e) {
        // Missing or malformed attribution must not block otherwise valid forms.
      }
    }

    const honey = formData.get('additional-info')
    const blockReason =
      typeof honey === 'string' && honey.trim().length > 0
        ? 'honeypot'
        : blockedCampaign
          ? 'blocked-campaign'
          : undefined
    if (blockReason) {
      // Silently accept to not tip off bots, but do not forward to Forms
      const accept = request.headers.get('accept') || ''
      logGateEvent({
        action: 'forms-gate.submission',
        result: 'blocked',
        reason: blockReason,
        status: accept.includes('application/json') ? 200 : 303,
      })
      if (accept.includes('application/json')) {
        return new Response(JSON.stringify({ ok: true, skipped: true }), {
          status: 200,
          headers: {
            'content-type': 'application/json',
            'x-forms-gate': blockReason,
          },
        })
      }
      return new Response(null, {
        status: 303,
        headers: { Location: '/thank-you/', 'x-forms-gate': blockReason },
      })
    }

    const formName = formData.get('form-name')
    const capToken = formData.get('cap-token')

    if (!formName || (typeof formName === 'string' && formName.trim() === '')) {
      logGateEvent({
        action: 'forms-gate.validation',
        result: 'failed',
        reason: 'validation-error',
        status: 422,
      })
      return new Response(
        JSON.stringify({ ok: false, error: 'Missing form-name' }),
        {
          status: 422,
          headers: {
            'content-type': 'application/json',
            'x-forms-gate': 'missing-form-name',
          },
        },
      )
    }

    if (!capToken || (typeof capToken === 'string' && capToken.trim() === '')) {
      const accept = request.headers.get('accept') || ''
      logGateEvent({
        action: 'forms-gate.submission',
        result: 'blocked',
        reason: 'missing-token',
        status: accept.includes('application/json') ? 422 : 303,
      })
      if (accept.includes('application/json')) {
        return new Response(
          JSON.stringify({ ok: false, error: 'Missing cap-token' }),
          {
            status: 422,
            headers: {
              'content-type': 'application/json',
              'x-forms-gate': 'missing-cap-token',
            },
          },
        )
      }
      return new Response(null, {
        status: 303,
        headers: {
          Location: '/captcha-required/',
          'x-forms-gate': 'missing-cap-token',
        },
      })
    }

    // Use the function URL so successful form submissions do not consume the
    // public /api/validate redirect rate-limit bucket.
    const validateUrl = new URL(
      '/.netlify/functions/cap/validate',
      request.url,
    ).toString()
    const internalSecret = getInternalSecret()
    let valid = false
    try {
      const validateHeaders: Record<string, string> = {
        'content-type': 'application/json',
      }
      if (internalSecret) {
        validateHeaders['x-loumarc-client-source'] = requestSource
        validateHeaders['x-loumarc-internal-secret'] = internalSecret
      }

      const res = await fetch(validateUrl, {
        method: 'POST',
        headers: validateHeaders,
        body: JSON.stringify({ token: String(capToken) }),
      })

      if (!res.ok) {
        logGateEvent({
          action: 'forms-gate.validation',
          result: 'failed',
          reason: 'upstream-forwarding',
          status: 503,
          upstreamStatus: res.status,
        })
        return capUnavailableResponse()
      }

      const data = await res.json()
      valid = Boolean(data && data.success)
    } catch (_e) {
      logGateEvent({
        action: 'forms-gate.validation',
        result: 'failed',
        reason: 'upstream-forwarding',
        status: 503,
      })
      return capUnavailableResponse()
    }

    if (!valid) {
      logGateEvent({
        action: 'forms-gate.submission',
        result: 'blocked',
        reason: 'invalid-token',
        status: 422,
      })
      return new Response(
        JSON.stringify({ ok: false, error: 'Invalid cap-token' }),
        {
          status: 422,
          headers: {
            'content-type': 'application/json',
            'x-forms-gate': 'invalid-cap',
          },
        },
      )
    }

    let upstream: Response | undefined
    try {
      upstream = await context.next(forwardReq)
    } catch (_e) {
      logGateEvent({
        action: 'forms-gate.forward',
        result: 'failed',
        reason: 'upstream-forwarding',
        status: 502,
      })
      return new Response(
        JSON.stringify({ ok: false, error: 'Forward failed' }),
        {
          status: 502,
          headers: {
            'content-type': 'application/json',
            'x-forms-gate': 'forward-failed',
          },
        },
      )
    }

    const accept = request.headers.get('accept') || ''
    const upstreamStatus = upstream?.status ?? 200
    const upstreamOk = upstreamStatus < 400
    if (accept.includes('application/json')) {
      if (upstreamOk) {
        logGateEvent({
          action: 'forms-gate.forward',
          result: 'forwarded',
          reason: 'forwarded',
          status: 200,
          upstreamStatus,
        })
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: {
            'content-type': 'application/json',
            'x-forms-gate': 'ok',
            'x-forms-gate-upstream-status': String(upstreamStatus),
          },
        })
      }
      logGateEvent({
        action: 'forms-gate.forward',
        result: 'failed',
        reason: 'upstream-forwarding',
        status: 502,
        upstreamStatus,
      })
      return new Response(
        JSON.stringify({
          ok: false,
          error: 'Forms processing failed',
          status: upstreamStatus,
        }),
        {
          status: 502,
          headers: {
            'content-type': 'application/json',
            'x-forms-gate': 'upstream-error',
            'x-forms-gate-upstream-status': String(upstreamStatus),
          },
        },
      )
    }

    if (upstreamOk) {
      logGateEvent({
        action: 'forms-gate.forward',
        result: 'forwarded',
        reason: 'forwarded',
        status: 303,
        upstreamStatus,
      })
      return new Response(null, {
        status: 303,
        headers: {
          Location: '/thank-you/',
          'x-forms-gate': 'ok',
          'x-forms-gate-upstream-status': String(upstreamStatus),
        },
      })
    }
    logGateEvent({
      action: 'forms-gate.forward',
      result: 'failed',
      reason: 'upstream-forwarding',
      status: upstreamStatus,
      upstreamStatus,
    })
    return upstream as Response
  } catch (err) {
    const { pathname } = new URL(request.url)
    logFormSpamEvent({
      surface: 'forms-gate',
      action: 'forms-gate.request',
      result: 'failed',
      reason: 'operational-error',
      method: request.method,
      path: pathname,
      source: getRequestSource(request, context),
      status: 500,
      errorType: (err as any)?.name || 'Error',
    })
    return new Response(JSON.stringify({ ok: false, error: 'Edge crash' }), {
      status: 500,
      headers: { 'content-type': 'application/json', 'x-forms-gate': 'crash' },
    })
  }
}

function getInternalSecret() {
  return (globalThis as any).Netlify?.env?.get?.(
    'LOUMARC_INTERNAL_RATE_LIMIT_SECRET',
  )
}

function capUnavailableResponse() {
  return new Response(
    JSON.stringify({ ok: false, error: 'Verification unavailable' }),
    {
      status: 503,
      headers: {
        'content-type': 'application/json',
        'x-forms-gate': 'cap-unavailable',
      },
    },
  )
}

export const config = {
  path: '/forms/*',
  method: 'POST',
  rateLimit: {
    windowLimit: RATE_LIMIT_POLICIES.formsSubmit.nativeWindowLimit,
    windowSize: RATE_LIMIT_POLICIES.formsSubmit.nativeWindowSize,
    aggregateBy: ['ip', 'domain'],
  },
}
