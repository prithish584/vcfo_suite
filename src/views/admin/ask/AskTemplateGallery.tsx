'use client';

import Link from 'next/link';
import { SEO } from '@/components/SEO';
import { PageTransition } from '@/components/shell/PageTransition';
import { PageBackCluster } from '@/components/shell/PageBackButton';
import { buttonVariants } from '@/components/ui/button-variants';
import { Tag } from '@/components/ui/spectrum-chip';
import { BlockRenderer } from '@/components/ask/visuals/blocks/BlockRenderer';
import { BLOCK_SAMPLE_LIST } from '@/components/ask/visuals/blocks/samples';

/**
 * Every answer template with sample data, in the same card an answer uses. It is the place to look
 * at a template before and after a design change. The samples are fixed and name no real client.
 */
export default function AskTemplateGallery() {
  return (
    <PageTransition>
      <SEO title="Ask VCFO answer templates" description="Every predefined template an answer can use" path="/app/admin/ask-vcfo/templates" />
      <div className="grid gap-5">
        <div className="flex flex-wrap items-center gap-3">
          <PageBackCluster className="min-w-0 flex-[1_1_240px]">
            <h1 className="text-[28px] font-medium leading-9 tracking-[-0.01em] text-ink">Answer templates</h1>
          </PageBackCluster>
          <Link href="/app/admin/ask-vcfo/teach" className={buttonVariants({ variant: 'secondary', size: 'sm' })}>
            Teach
          </Link>
        </div>
        <ul className="grid items-start gap-4 lg:grid-cols-2">
          {BLOCK_SAMPLE_LIST.map((block) => (
            <li key={block.type} className="grid min-w-0 gap-2">
              <Tag>{block.type}</Tag>
              <article className="grid min-w-0 gap-3 rounded-md border-1.5 border-line bg-surface-raised px-3 py-3 text-[13px]">
                <BlockRenderer blocks={[block]} />
              </article>
            </li>
          ))}
        </ul>
      </div>
    </PageTransition>
  );
}
