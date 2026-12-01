import { afterEach, describe, expect, it, vi } from 'vitest';
import { CLIENT_TOOLS } from '@/lib/ask/tools/client';
import { MY_DAY_TOOLS } from '@/lib/ask/tools/my-day';
import { STAFF_TOOLS } from '@/lib/ask/tools/staff';
import { STAFF_AREA_TOOLS } from '@/lib/ask/tools/staff-areas';
import { CONNECTOR_TOOLS, connectorTool, connectorTools, NOT_FOR_AGENT_LOOP } from './index';

afterEach(() => vi.unstubAllEnvs());

const names = (tools: ReadonlyArray<{ definition: { name: string } }>) => tools.map((t) => t.definition.name);

describe('CONNECTOR_TOOLS', () => {
  it('names every tool by its own key', () => {
    for (const [key, tool] of Object.entries(CONNECTOR_TOOLS)) expect(tool.definition.name, key).toBe(key);
  });

  it('shares no tool name with the firm, area, My Day or client tools', () => {
    const existing = new Set([...Object.keys(STAFF_TOOLS), ...Object.keys(STAFF_AREA_TOOLS), ...Object.keys(MY_DAY_TOOLS), ...Object.keys(CLIENT_TOOLS)]);
    const clashes = Object.keys(CONNECTOR_TOOLS).filter((name) => existing.has(name));
    expect(clashes).toEqual([]);
  });

  it('holds the twenty Phase 3 reads, the two Phase 4 reads, the ask-general SharePoint list, findClient, calculate, queryRecords, getTallyOutstanding and webSearch, each with an object schema', () => {
    expect(Object.keys(CONNECTOR_TOOLS)).toHaveLength(28);
    expect(Object.keys(CONNECTOR_TOOLS)).toContain('queryRecords');
    expect(Object.keys(CONNECTOR_TOOLS)).toContain('calculate');
    expect(Object.keys(CONNECTOR_TOOLS)).toContain('getTallyOutstanding');
    expect(Object.keys(CONNECTOR_TOOLS)).toContain('listSharePointClientFolders');
    expect(Object.keys(CONNECTOR_TOOLS)).toContain('findClient');
    expect(Object.keys(CONNECTOR_TOOLS).slice(-3)).toEqual(['listApprovalsInbox', 'listAgentRuns', 'webSearch']);
    for (const tool of Object.values(CONNECTOR_TOOLS)) expect(tool.definition.input_schema.type).toBe('object');
  });
});

describe('connectorTools', () => {
  it('offers the Outlook reads only when OUTLOOK_MAIL_READ_ENABLED is true', () => {
    vi.stubEnv('OUTLOOK_MAIL_READ_ENABLED', '');
    expect(names(connectorTools())).not.toContain('searchMyMail');
    expect(connectorTool('searchMyMail')).toBeUndefined();
    vi.stubEnv('OUTLOOK_MAIL_READ_ENABLED', 'true');
    expect(names(connectorTools())).toEqual(expect.arrayContaining(['searchMyMail', 'readMyMail', 'listMyCalendar']));
    expect(connectorTool('searchMyMail')?.definition.name).toBe('searchMyMail');
  });

  it('keeps checkGstin out of the agent loop only', () => {
    expect(NOT_FOR_AGENT_LOOP.has('checkGstin')).toBe(true);
    expect(names(connectorTools({ mailRead: true }))).toContain('checkGstin');
    expect(names(connectorTools({ mailRead: true, forAgent: true }))).not.toContain('checkGstin');
  });

  it('keeps a fixed order, so the cached tool list does not move between calls', () => {
    expect(names(connectorTools({ mailRead: true }))).toEqual(Object.keys(CONNECTOR_TOOLS));
  });

  it('finds no tool by an inherited name', () => {
    expect(connectorTool('toString')).toBeUndefined();
    expect(connectorTool('listTasks')).toBeUndefined();
  });
});
