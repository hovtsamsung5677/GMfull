import { diffAuditValues } from './audit.interceptor';

describe('diffAuditValues', () => {
  it('returns only changed fields and ignores timestamps', () => {
    const result = diffAuditValues(
      { id: '1', name: 'Old', price: 100, updatedAt: '2026-01-01', meta: { a: 1 } },
      { id: '1', name: 'New', price: 100, updatedAt: '2026-01-02', meta: { a: 2 } },
    );
    expect(result).toEqual({
      name: { from: 'Old', to: 'New' },
      meta: { from: { a: 1 }, to: { a: 2 } },
    });
  });

  it('returns null when nothing changed', () => {
    expect(diffAuditValues({ id: '1', name: 'Same' }, { id: '1', name: 'Same' })).toBeNull();
  });
});
