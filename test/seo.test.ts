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
