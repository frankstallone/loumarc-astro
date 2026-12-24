import { urlForImage } from '../api/urlForImage';

interface ImageUrlBuilderOptions {
  title: string;
  width: number;
  height: number;
  format: 'webp' | 'jpg';
  quality: number;
  index?: number;
  imgObj: any; // Sanity image object
}

export interface PortableTextHeading {
  content: string;
  htmlTag: string;
}

export function spaceToDash(title: string) {
  return title.toLowerCase().replace(/\s/g, '-');
}

export function getSeoStrings(
  index: number,
  secondaryInfo?: Array<string> | null,
) {
  const seoLocations = [
    'new-jersey',
    'southern-new-jersey',
    'central-new-jersey',
    'northern-new-jersey',
    'near-me',
  ];
  const secondaryInfoStrings = secondaryInfo ? secondaryInfo : seoLocations;

  if (secondaryInfoStrings[index]) {
    return `${secondaryInfoStrings[index]}`;
  } else {
    return `${secondaryInfoStrings[secondaryInfoStrings.length - 1]}-${
      index - secondaryInfoStrings.length + 1
    }`;
  }
}

export function getVanityURL(
  options: ImageUrlBuilderOptions,
  secondaryInfo?: Array<string> | null,
) {
  const originalURL = urlForImage(options.imgObj)
    .width(options.width)
    .height(options.height)
    .format(options.format)
    .quality(options.quality)
    .url();
  const originalURLQueryIndex = originalURL.indexOf('?');
  const pageTitleDashed = spaceToDash(options.title);

  if (secondaryInfo === null || options.index === undefined)
    return (
      originalURL.slice(0, originalURLQueryIndex) +
      `/${pageTitleDashed}.${options.format}` +
      originalURL.slice(originalURLQueryIndex)
    );

  const seoStrings = getSeoStrings(options.index, secondaryInfo);
  return (
    originalURL.slice(0, originalURLQueryIndex) +
    `/${pageTitleDashed}-${seoStrings}.${options.format}` +
    originalURL.slice(originalURLQueryIndex)
  );
}

export function getProductSchema(product: any, siteSettings: any) {
  const schemaImage = getVanityURL(
    {
      imgObj: product.image,
      title: `New Jersey ${product.title}`,
      width: 600,
      height: 450,
      format: 'jpg',
      quality: 90,
    },
    null,
  );
  function createOffer(items: Array<string>) {
    return items.map((item) => {
      return {
        '@type': 'Offer',
        itemOffered: {
          '@type': 'Service',
          name: item,
        },
      };
    });
  }

  const itemsOffered = createOffer(product.itemOfferedName);

  const productSchema = {
    '@context': 'http://schema.org/',
    '@type': 'Service',
    serviceType: product.title,
    description: product.schemaDescription,
    provider: {
      '@type': 'LocalBusiness',
      name: siteSettings.companyName,
      telephone: siteSettings.phoneNumber,
      logo: 'https://loumarcsigns.com/images/og-image.png',
      priceRange: '$$-$$$',
      image: schemaImage,
      address: {
        '@type': 'PostalAddress',
        streetAddress: siteSettings.schemaDotOrg.streetAddress,
        addressLocality: siteSettings.schemaDotOrg.addressLocality,
        addressRegion: siteSettings.schemaDotOrg.addressRegion,
        postalCode: siteSettings.schemaDotOrg.postalCode,
      },
    },
    areaServed: [
      {
        '@type': 'State',
        name: 'New Jersey',
        sameAs: 'https://en.wikipedia.org/wiki/New_Jersey',
      },
    ],
    hasOfferCatalog: {
      '@type': 'OfferCatalog',
      name: 'Unique Custom Signs',
      itemListElement: itemsOffered,
    },
  };

  return `<script type="application/ld+json">${JSON.stringify(
    productSchema,
    null,
    2,
  )}</script>`;
}

export function removeColonsAndPeriods(string: string) {
  return string.replace(/[:.]/g, '');
}

export function idsForHeadings(portableTextHeading: PortableTextHeading) {
  const { content, htmlTag } = portableTextHeading;
  const id = removeColonsAndPeriods(spaceToDash(content));
  return `<${htmlTag} id="${id}">${content}</${htmlTag}>`;
}
