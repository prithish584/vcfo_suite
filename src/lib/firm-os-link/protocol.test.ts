// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { handleMessage, RPC, type ProtocolServer } from './protocol';

const server: ProtocolServer = {
  tools: [{ name: 'getClientSnapshot', description: 'd', inputSchema: { type: 'object' }, annotations: { readOnlyHint: true } }],
  call: vi.fn(async (name: string) => ({ text: `ran ${name}`, isError: false })),
};
const get = vi.fn(async () => server);
const rpc = (method: string, params?: unknown, id: unknown = 1) => ({ jsonrpc: '2.0', id, method, ...(params === undefined ? {} : { params }) });

describe('Firm OS link protocol', () => {
  it('answers initialize with the asked version when known, and the tools capability', async () => {
    const reply = (await handleMessage(rpc('initialize', { protocolVersion: '2025-03-26' }), get)) as { result: Record<string, unknown> };
    expect(reply.result.protocolVersion).toBe('2025-03-26');
    expect(reply.result.capabilities).toEqual({ tools: { listChanged: false } });
    expect((reply.result.serverInfo as { name: string }).name).toBe('vcfo-suite');
    const other = (await handleMessage(rpc('initialize', { protocolVersion: '1999-01-01' }), get)) as { result: { protocolVersion: string } };
    expect(other.result.protocolVersion).toBe('2025-06-18');
    expect(get).not.toHaveBeenCalled();
  });

  it('gives nothing back for a notification, and {} for ping', async () => {
    expect(await handleMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }, get)).toBeNull();
    expect(await handleMessage(rpc('ping'), get)).toEqual({ jsonrpc: '2.0', id: 1, result: {} });
  });

  it('lists the tools and calls one by name', async () => {
    const list = (await handleMessage(rpc('tools/list'), get)) as { result: { tools: unknown[] } };
    expect(list.result.tools).toHaveLength(1);
    const call = (await handleMessage(rpc('tools/call', { name: 'getClientSnapshot', arguments: { client: 'Acme' } }, 'a'), get)) as { id: string; result: unknown };
    expect(call.id).toBe('a');
    expect(call.result).toEqual({ content: [{ type: 'text', text: 'ran getClientSnapshot' }], isError: false });
    expect(server.call).toHaveBeenCalledWith('getClientSnapshot', { client: 'Acme' });
  });

  it('refuses an unknown tool, bad arguments, an unknown method and a malformed message', async () => {
    expect(await handleMessage(rpc('tools/call', { name: 'deleteEverything' }), get)).toMatchObject({ error: { code: RPC.invalidParams } });
    expect(await handleMessage(rpc('tools/call', { name: 'getClientSnapshot', arguments: [1] }), get)).toMatchObject({ error: { code: RPC.invalidParams } });
    expect(await handleMessage(rpc('resources/list'), get)).toMatchObject({ error: { code: RPC.methodNotFound } });
    expect(await handleMessage({ id: 1, method: 'ping' }, get)).toMatchObject({ error: { code: RPC.invalidRequest } });
    expect(await handleMessage(rpc('ping', undefined, { x: 1 }), get)).toMatchObject({ id: null, error: { code: RPC.invalidRequest } });
  });
});
