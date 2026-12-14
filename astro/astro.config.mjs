import { defineConfig } from 'astro/config';
import sanityIntegration from '@sanity/astro';
import sitemap from '@astrojs/sitemap';
import partytown from '@astrojs/partytown';

import netlify from '@astrojs/netlify';

// https://astro.build/config
export default defineConfig({
  integrations: [
    sanityIntegration({
      projectId: 'yiwm54j7',
      dataset: 'production',
      apiVersion: '2023-04-24',
      useCdn: false,
    }),
    sitemap({
      // The thank-you page points to the homepage, and the request form is noindex.
      filter: (page) =>
        !['/thank-you/', '/request-form/'].includes(new URL(page).pathname),
    }),
    partytown(),
  ],

  site: 'https://loumarcsigns.com',
  compressHTML: true,
  adapter: netlify({
    devFeatures: {
      environmentVariables: true,
      images: false,
    },
  }),
});
