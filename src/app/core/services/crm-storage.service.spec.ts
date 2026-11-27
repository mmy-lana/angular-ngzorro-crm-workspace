import { TestBed } from '@angular/core/testing';
import { describe, expect, it, beforeAll, afterAll, beforeEach } from 'vitest';
import { CrmStorageService } from './crm-storage.service';
import { CRM_STORAGE_KEYS } from '@core/tokens/crm-storage.token';

/**
 * Minimal in-process BroadcastChannel stand-in. jsdom does not guarantee a
 * BroadcastChannel, and even where present its delivery semantics across the
 * same context are implementation-defined; this fake delivers to every other
 * instance on the channel — never the poster — exactly like the real API.
 */
class FakeBroadcastChannel {
  private static readonly registry = new Map<string, Set<FakeBroadcastChannel>>();
  public onmessage: ((event: { data: unknown }) => void) | null = null;

  constructor(public readonly name: string) {
    let peers = FakeBroadcastChannel.registry.get(name);
    if (!peers) {
      peers = new Set();
      FakeBroadcastChannel.registry.set(name, peers);
    }
    peers.add(this);
  }

  public postMessage(data: unknown): void {
    for (const peer of FakeBroadcastChannel.registry.get(this.name) ?? []) {
      if (peer !== this) {
        queueMicrotask(() => peer.onmessage?.({ data }));
      }
    }
  }

  public close(): void {
    FakeBroadcastChannel.registry.get(this.name)?.delete(this);
  }
}

const originalBroadcastChannel = (globalThis as { BroadcastChannel?: unknown }).BroadcastChannel;
const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

interface Row {
  id: string;
  name: string;
  version: number;
}

const row = (id: string, name: string, version: number): Row => ({ id, name, version });

describe('CrmStorageService', () => {
  beforeAll(() => {
    (globalThis as { BroadcastChannel?: unknown }).BroadcastChannel = FakeBroadcastChannel;
  });

  afterAll(() => {
    (globalThis as { BroadcastChannel?: unknown }).BroadcastChannel = originalBroadcastChannel;
  });

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({});
  });

  function service(): CrmStorageService {
    return TestBed.inject(CrmStorageService);
  }

  describe('load/save', () => {
    it('round-trips values', () => {
      const s = service();
      s.save(CRM_STORAGE_KEYS.ACCOUNTS, [row('a', 'Acme', 1)]);
      expect(s.load(CRM_STORAGE_KEYS.ACCOUNTS)).toEqual([row('a', 'Acme', 1)]);
    });

    it('returns null for corrupt JSON instead of throwing', () => {
      localStorage.setItem(CRM_STORAGE_KEYS.ACCOUNTS, '{ not json');
      expect(service().load(CRM_STORAGE_KEYS.ACCOUNTS)).toBeNull();
    });

    it('returns null for absent keys', () => {
      expect(service().load(CRM_STORAGE_KEYS.ACCOUNTS)).toBeNull();
    });
  });

  describe('tombstones', () => {
    it('records, reads and clears a deletion', () => {
      const s = service();
      s.recordTombstone('row-1', 3);
      expect(s.readTombstones().get('row-1')?.version).toBe(3);
      s.clearTombstone('row-1');
      expect(s.readTombstones().has('row-1')).toBe(false);
    });

    it('keeps the strongest deletion: a higher version supersedes', () => {
      const s = service();
      s.recordTombstone('row-1', 3);
      s.recordTombstone('row-1', 7);
      expect(s.readTombstones().get('row-1')?.version).toBe(7);
      s.recordTombstone('row-1', 2);
      expect(s.readTombstones().get('row-1')?.version).toBe(7);
    });

    it('ignores empty ids', () => {
      const s = service();
      s.recordTombstone('', 1);
      expect(s.readTombstones().size).toBe(0);
    });
  });

  describe('cross-window merge (mergeByVersion via sync channel)', () => {
    it('keeps the highest version per id when a peer envelope arrives', async () => {
      const s = service();
      s.save(CRM_STORAGE_KEYS.ACCOUNTS, [row('a', 'local v1', 1), row('b', 'keep', 1)]);
      const peer = new FakeBroadcastChannel('ng-crm-workspace-sync');
      peer.postMessage({
        key: CRM_STORAGE_KEYS.ACCOUNTS,
        origin: 'peer-window',
        value: [row('a', 'remote v2', 2), row('b', 'stale v1', 1)],
        tombstones: []
      });
      await flush();
      const merged = s.load<Row[]>(CRM_STORAGE_KEYS.ACCOUNTS);
      expect(merged?.find((r) => r.id === 'a')?.name).toBe('remote v2');
      expect(merged?.find((r) => r.id === 'b')?.name).toBe('keep');
    });

    it('never resurrects a tombstoned row from a stale copy', async () => {
      const s = service();
      s.save(CRM_STORAGE_KEYS.ACCOUNTS, [row('a', 'alive', 4)]);
      s.recordTombstone('a', 4);
      const peer = new FakeBroadcastChannel('ng-crm-workspace-sync');
      peer.postMessage({
        key: CRM_STORAGE_KEYS.ACCOUNTS,
        origin: 'peer-window',
        value: [row('a', 'stale copy', 2)],
        tombstones: []
      });
      await flush();
      expect(s.load<Row[]>(CRM_STORAGE_KEYS.ACCOUNTS) ?? []).toEqual([]);
    });

    it('lets a strictly newer row clear a tombstone (deliberate re-creation)', async () => {
      const s = service();
      s.recordTombstone('a', 4);
      const peer = new FakeBroadcastChannel('ng-crm-workspace-sync');
      peer.postMessage({
        key: CRM_STORAGE_KEYS.ACCOUNTS,
        origin: 'peer-window',
        value: [row('a', 'recreated v6', 6)],
        tombstones: []
      });
      await flush();
      expect(s.load<Row[]>(CRM_STORAGE_KEYS.ACCOUNTS)?.find((r) => r.id === 'a')?.name).toBe('recreated v6');
    });

    it('adopts tombstones carried in an envelope before merging', async () => {
      const s = service();
      s.save(CRM_STORAGE_KEYS.ACCOUNTS, [row('dead', 'local', 1)]);
      const peer = new FakeBroadcastChannel('ng-crm-workspace-sync');
      peer.postMessage({
        key: CRM_STORAGE_KEYS.ACCOUNTS,
        origin: 'peer-window',
        value: [row('dead', 'peer copy', 1)],
        tombstones: [{ id: 'dead', deletedAt: '2026-01-01T00:00:00.000Z', version: 5 }]
      });
      await flush();
      expect(s.load<Row[]>(CRM_STORAGE_KEYS.ACCOUNTS) ?? []).toEqual([]);
      expect(s.readTombstones().has('dead')).toBe(true);
    });

    it('ignores envelopes for non-allowlisted keys and non-array payloads', async () => {
      const s = service();
      const peer = new FakeBroadcastChannel('ng-crm-workspace-sync');
      peer.postMessage({ key: CRM_STORAGE_KEYS.SCHEMA_VERSION, origin: 'peer', value: [1, 2] });
      peer.postMessage({ key: 'unknown_key', origin: 'peer', value: [] });
      peer.postMessage({ key: CRM_STORAGE_KEYS.ACCOUNTS, origin: 'peer', value: { not: 'an array' } });
      await flush();
      expect(localStorage.getItem(CRM_STORAGE_KEYS.SCHEMA_VERSION)).toBeNull();
      expect(localStorage.getItem('unknown_key')).toBeNull();
      expect(s.load(CRM_STORAGE_KEYS.ACCOUNTS)).toBeNull();
    });
  });

  describe('migrate()', () => {
    it('stamps version 1 and dedupes v0 records', () => {
      localStorage.setItem(CRM_STORAGE_KEYS.SCHEMA_VERSION, JSON.stringify(0));
      localStorage.setItem(
        CRM_STORAGE_KEYS.ACCOUNTS,
        JSON.stringify([
          { id: 'dup', name: 'first' },
          { id: 'dup', name: 'second' },
          { id: 'plain', name: 'ok' }
        ])
      );
      const s = service();
      s.migrate();
      const rows = s.load<Row[]>(CRM_STORAGE_KEYS.ACCOUNTS) ?? [];
      expect(rows).toHaveLength(2);
      expect(rows.every((r) => r.version >= 1)).toBe(true);
    });
  });
});
