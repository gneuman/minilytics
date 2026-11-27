import { describe, expect, it } from 'vitest';
import { matchProperty } from '../src/worker/seo';
import { trendOf } from '../src/worker/portfolio';

describe('matchProperty', () => {
  const props = [
    { siteUrl: 'https://www.other.com/', permissionLevel: 'siteOwner' },
    { siteUrl: 'https://www.acme.com/', permissionLevel: 'siteFullUser' },
    { siteUrl: 'sc-domain:acme.com', permissionLevel: 'siteRestrictedUser' },
  ];
  it('prefers the domain property', () => expect(matchProperty('acme.com', props)).toBe('sc-domain:acme.com'));
  it('falls back to the URL-prefix property', () => expect(matchProperty('www.other.com', props)).toBe('https://www.other.com/'));
  it('returns null when nothing matches', () => expect(matchProperty('nope.com', props)).toBeNull());
});

describe('trendOf', () => {
  it('classifies growth', () => {
    expect(trendOf({ cur: 120, prev: 100 })).toBe('growing');
    expect(trendOf({ cur: 103, prev: 100 })).toBe('steady');
    expect(trendOf({ cur: 80, prev: 100 })).toBe('declining');
    expect(trendOf({ cur: 5, prev: 0 })).toBe('new');
  });
});

import { clientKeys } from '../src/worker/atribucion';

describe('clientKeys', () => {
  it('lists client, deal, email and company, skipping a name that is an email', () => {
    expect(clientKeys({ id: 'x', customer_id: 'n1', deal_id: 'd9', email: 'A@B.mx', name: ' ACME SA ' }).map((k) => k.key)).toEqual([
      'cliente:n1',
      'deal:d9',
      'email:a@b.mx',
      'empresa:acme sa',
    ]);
    expect(clientKeys({ id: 'x', customer_id: null, deal_id: null, email: null, name: 'nick@x.com' })).toEqual([]);
  });
});

import { referidoDeVisita } from '../src/worker/atribucion';

describe('referidoDeVisita', () => {
  it('takes ?ref= first, then utm_source when the medium is a referral', () => {
    expect(referidoDeVisita({ ref: 'moshe', utm_source: 'x', utm_medium: 'referral' })).toBe('moshe');
    expect(referidoDeVisita({ ref: null, utm_source: 'Moshe Drezner', utm_medium: 'referido' })).toBe('Moshe Drezner');
    expect(referidoDeVisita({ ref: null, utm_source: 'linkedin', utm_medium: 'social' })).toBeNull();
  });
});
