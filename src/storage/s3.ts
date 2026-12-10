import 'server-only';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { isDemoScope } from '@/db/demo-scope';

/**
 * Object storage. Replaces Supabase Storage.
 *
 * The magic here: this SAME code talks to MinIO on your laptop and to real
 * S3 on AWS. The only difference is env vars:
 *
 *   LOCAL (MinIO):  S3_ENDPOINT=http://localhost:9000, S3_FORCE_PATH_STYLE=true
 *   AWS (S3):       no S3_ENDPOINT, S3_REGION=ap-south-1, IAM role or keys
 *
 * That is dev/prod parity: you test the real storage path locally and change
 * nothing but configuration when you deploy.
 *
 * SECURITY: objects are private. Clients get short-lived signed URLs, scoped
 * per request. Never make the bucket public. On AWS, enable "block all public
 * access" and encrypt with KMS (see infra/storage.tf).
 */
const forcePathStyle = process.env.S3_FORCE_PATH_STYLE === 'true';

const s3 = new S3Client({
  region: process.env.S3_REGION || 'us-east-1',
  endpoint: process.env.S3_ENDPOINT || undefined, // undefined => real AWS S3
  forcePathStyle,
  credentials:
    process.env.S3_ACCESS_KEY_ID && process.env.S3_SECRET_ACCESS_KEY
      ? {
          accessKeyId: process.env.S3_ACCESS_KEY_ID,
          secretAccessKey: process.env.S3_SECRET_ACCESS_KEY,
        }
      : undefined, // undefined => use the App Runner IAM role on AWS
});

const BUCKET = process.env.S3_BUCKET || 'vcfo-documents';

/**
 * PLAN H2: inside a demo scope (a demo login's request or job, src/db/demo-scope.ts) every object
 * key gets this prefix when it reaches S3, so demo uploads sit apart from real files and a demo
 * login can never read a real object, even with a real path. The keys callers pass and the paths
 * stored in the database stay unprefixed; the prefix is added and removed only here.
 */
export const DEMO_KEY_PREFIX = 'demo/';

/** The key as stored in S3 for the current scope. */
export async function physicalKey(key: string): Promise<string> {
  return (await isDemoScope()) ? `${DEMO_KEY_PREFIX}${key.replace(/^\/+/, '')}` : key;
}

export async function putObject(
  key: string,
  body: Buffer | Uint8Array | string,
  contentType?: string,
): Promise<void> {
  await s3.send(
    new PutObjectCommand({
      Bucket: BUCKET,
      Key: await physicalKey(key),
      Body: body,
      ContentType: contentType,
    }),
  );
}

/**
 * Fetch an object's bytes. Returns null when the object is missing rather than
 * throwing — several callers (docx regeneration, previews) treat "not there"
 * as a normal branch and repair it.
 */
export async function getObjectBuffer(key: string): Promise<Buffer | null> {
  try {
    const res = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: await physicalKey(key) }));
    if (!res.Body) return null;
    return Buffer.from(await res.Body.transformToByteArray());
  } catch (error) {
    const name = (error as { name?: string })?.name;
    if (name === 'NoSuchKey' || name === 'NotFound') return null;
    throw error;
  }
}

/**
 * True when an object exists at the key. A missing object is false, not an error; any other
 * failure (no bucket, no access) is thrown so the caller sees it.
 */
export async function objectExists(key: string): Promise<boolean> {
  try {
    await s3.send(new HeadObjectCommand({ Bucket: BUCKET, Key: await physicalKey(key) }));
    return true;
  } catch (error) {
    const e = error as { name?: string; $metadata?: { httpStatusCode?: number } };
    if (e?.name === 'NotFound' || e?.name === 'NoSuchKey' || e?.$metadata?.httpStatusCode === 404) return false;
    throw error;
  }
}

/** How storage serves a signed link: saved as a file, or shown in the (new) tab. */
export interface SignedUrlOptions {
  disposition?: 'attachment' | 'inline';
  /** The name the browser saves the file under. */
  fileName?: string;
}

/** `Content-Disposition` for a signed link: an ASCII name plus the UTF-8 name. */
function responseDisposition(options: SignedUrlOptions): string | undefined {
  if (!options.disposition) return undefined;
  const name = options.fileName?.trim();
  if (!name) return options.disposition;
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '') || 'file';
  return `${options.disposition}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

/**
 * Short-lived download URL (default 5 minutes). With `disposition: 'attachment'` storage serves
 * the file as a download, so a browser that follows the link saves it and stays on the page.
 */
export async function signedDownloadUrl(
  key: string,
  expiresInSeconds = 300,
  options: SignedUrlOptions = {},
): Promise<string> {
  return getSignedUrl(
    s3,
    new GetObjectCommand({ Bucket: BUCKET, Key: await physicalKey(key), ResponseContentDisposition: responseDisposition(options) }),
    { expiresIn: expiresInSeconds },
  );
}

/**
 * Every object under a key prefix (paginated). Used by repositories only —
 * e.g. the client Documents page lists earlier uploads of a milestone field
 * (`milestone-documents/{engagement}/{field}/…`) as "Replaced" versions.
 */
export async function listObjects(
  prefix: string,
  maxKeys = 5000,
): Promise<Array<{ key: string; size: number | null; lastModified: string | null }>> {
  const out: Array<{ key: string; size: number | null; lastModified: string | null }> = [];
  let token: string | undefined;
  const demo = await isDemoScope();
  const physicalPrefix = demo ? `${DEMO_KEY_PREFIX}${prefix.replace(/^\/+/, '')}` : prefix;
  do {
    const res = await s3.send(
      new ListObjectsV2Command({ Bucket: BUCKET, Prefix: physicalPrefix, ContinuationToken: token }),
    );
    for (const o of res.Contents ?? []) {
      if (!o.Key) continue;
      // Callers see the same keys they would outside the demo scope.
      if (demo && !o.Key.startsWith(DEMO_KEY_PREFIX)) continue;
      out.push({
        key: demo ? o.Key.slice(DEMO_KEY_PREFIX.length) : o.Key,
        size: o.Size ?? null,
        lastModified: o.LastModified ? o.LastModified.toISOString() : null,
      });
    }
    token = res.IsTruncated ? res.NextContinuationToken : undefined;
  } while (token && out.length < maxKeys);
  return out;
}

export async function deleteObject(key: string): Promise<void> {
  await s3.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: await physicalKey(key) }));
}

/**
 * The original had one Supabase Storage BUCKET per document family
 * ('milestone-documents', 'knowledge-bank', 'engagement-documents'). On S3 we
 * use ONE bucket and turn each of those into a key PREFIX.
 *
 * Object *paths* stored in the database (checklist_state responses,
 * knowledge_bank_files.storage_path, …) stay byte-identical to the originals —
 * the prefix is applied only when we actually talk to S3. That keeps every
 * LIFTed path parser (isMilestoneStoragePath, fileNameFromStoragePath, …)
 * correct and means stored data is portable between the two backends.
 */
export type StorageBucket =
  | 'milestone-documents'
  | 'knowledge-bank'
  | 'engagement-documents';

export function bucketKey(bucket: StorageBucket, storagePath: string): string {
  const clean = storagePath.replace(/^\/+/, '');
  return `${bucket}/${clean}`;
}
