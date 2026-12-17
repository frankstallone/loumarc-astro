# Netlify form verification

**Every PR to main.** The homepage (`main`), request form (`test-001`) and
accessibility statement (`accessibility`) all post to `/forms/submit`. An Astro
catch-all once returned a 404 there after verification had already succeeded.

`Verify Netlify form route` waits up to ten minutes for a ready preview of the
exact PR head on Loumarc’s project. It uses public Netlify metadata and a
deploy-specific URL. The GET must return 200 directly and match
`astro/public/forms/submit.html` byte for byte. Astro copies this file unchanged
into `dist`. The preview-only rule in `astro/netlify.toml` keeps Netlify from
skipping PRs that change only files outside `astro/`. A missing preview fails
the check. If a deploy was delayed or required approval, rerun the check once
that commit has a ready preview among the project's latest 50 deploys.

To replay with Node 22+ from the repository root, check out the PR head and run

```sh
node verification/forms/check-form-route.mjs "$PR_NUMBER" "$(git rev-parse HEAD)"
```

**When forms or hosting change.** GET checks routing only. Keep the local
campaign, honeypot and single-use verification tests. On an isolated project
with internal-only notifications, exercise all three forms through normal
human verification. For each unique synthetic inquiry confirm the thank-you,
one correctly attributed Verified record and one matching test inbox receipt.
Check for an existing record before retrying an uncertain submission.

**Future checks.** Add small independent checks here. If retries, queues or
deduplication become part of the product, consider modeling lost responses and
duplicate delivery with TLA+ and EveryState. This check needs only Node.
