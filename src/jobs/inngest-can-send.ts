/**
 * True when this process can hand an event to Inngest: an event key is set, or `INNGEST_DEV` points
 * the SDK at a local dev server. Production has neither today, so `inngest.send` would only throw.
 * Every queue that falls back to running in this process asks here.
 */
export function inngestCanSend(): boolean {
  return Boolean(process.env.INNGEST_EVENT_KEY?.trim() || process.env.INNGEST_DEV?.trim());
}
