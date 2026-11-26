import { describe, expect, it } from 'vitest';
import { parseGoalInput } from '../src/worker/lib/goal-input';

describe('parseGoalInput', () => {
  it('takes visitor_id and name as before', () => {
    expect(parseGoalInput({ visitor_id: 'v1', name: 'signup' })).toEqual({ ok: true, name: 'signup', visitorId: 'v1', email: null, props: null });
  });
  it('accepts an email instead of visitor_id, lower-cased like identify', () => {
    expect(parseGoalInput({ email: ' Ana@Acme.COM ', name: 'reserva_completada' })).toMatchObject({ ok: true, visitorId: null, email: 'ana@acme.com' });
  });
  it('rejects a goal with no way to find the visitor, or no name', () => {
    expect(parseGoalInput({ name: 'x' }).ok).toBe(false);
    expect(parseGoalInput({ email: 'no-es-correo', name: 'x' }).ok).toBe(false);
    expect(parseGoalInput({ visitor_id: 'v1' }).ok).toBe(false);
    expect(parseGoalInput(null).ok).toBe(false);
  });
  it('caps the name at 64 and props at 1000 characters', () => {
    const g = parseGoalInput({ visitor_id: 'v', name: 'n'.repeat(80), props: { a: 'x'.repeat(2000) } });
    expect(g.ok && g.name.length).toBe(64);
    expect(g.ok && g.props!.length).toBe(1000);
  });
});
