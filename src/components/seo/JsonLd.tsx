import { serializeJsonLd, type JsonLdNode } from '@/lib/seo/json-ld';

/**
 * Structured data for a public page. A plain <script> tag, rendered on the server, as the Next.js
 * JSON-LD guide advises (next/script is for code that runs; this is data).
 */
export function JsonLd({ data }: { data: JsonLdNode }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }} />;
}
