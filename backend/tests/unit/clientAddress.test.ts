import { describe, expect, it } from 'vitest';
import {
  addressMatchesCidr,
  createProxyTrustPredicate,
  normalizeLimiterAddress,
  parseAddress,
  parseCidr,
  parseTrustedProxyCidrs,
} from '../../src/security/clientAddress.js';

describe('parseAddress', () => {
  it('parses dotted IPv4 addresses into a 32-bit value', () => {
    expect(parseAddress('192.168.1.10')).toEqual({ family: 4, bits: 0xc0a8010an, normalized: '192.168.1.10' });
  });

  it('rejects text that is not an address and zone-scoped IPv6 addresses', () => {
    expect(parseAddress('not-an-address')).toBeUndefined();
    expect(parseAddress('fe80::1%eth0')).toBeUndefined();
  });

  it('expands compressed IPv6 addresses to eight groups', () => {
    expect(parseAddress('2001:db8::1')).toMatchObject({ family: 6, normalized: '2001:db8:0:0:0:0:0:1' });
    expect(parseAddress('::1')).toMatchObject({ family: 6, normalized: '0:0:0:0:0:0:0:1' });
    expect(parseAddress('fe80::')).toMatchObject({ family: 6, normalized: 'fe80:0:0:0:0:0:0:0' });
    expect(parseAddress('1:2:3:4:5:6:7:8')).toMatchObject({ family: 6, normalized: '1:2:3:4:5:6:7:8' });
  });

  it('accepts an embedded IPv4 tail in IPv6 notation', () => {
    expect(parseAddress('1:2:3:4:5:6:1.2.3.4')).toMatchObject({ family: 6, normalized: '1:2:3:4:5:6:102:304' });
  });

  it('reports IPv4-mapped IPv6 addresses as IPv4', () => {
    expect(parseAddress('::ffff:192.0.2.1')).toEqual({ family: 4, bits: 0xc0000201n, normalized: '192.0.2.1' });
  });

  it('rejects malformed IPv6 forms', () => {
    expect(parseAddress('1::2::3')).toBeUndefined();
    expect(parseAddress('1:2:3:4:5:6:7:8:9')).toBeUndefined();
    expect(parseAddress('1:2:3:4:5:6:7:8::')).toBeUndefined();
    expect(parseAddress('1:2:3:4:5:6:7:1.2.3.999')).toBeUndefined();
  });
});

describe('parseCidr', () => {
  it('masks the host bits of an IPv4 network', () => {
    expect(parseCidr('10.1.2.3/8')).toMatchObject({ family: 4, prefix: 8, normalized: '10.1.2.3', bits: 0x0a000000n });
  });

  it('uses the full address length when no prefix is given', () => {
    expect(parseCidr('10.1.2.3')).toMatchObject({ family: 4, prefix: 32, bits: 0x0a010203n });
    expect(parseCidr('2001:db8::1')).toMatchObject({ family: 6, prefix: 128 });
  });

  it('handles the extreme prefixes', () => {
    expect(parseCidr('10.1.2.3/0').bits).toBe(0n);
    expect(parseCidr('10.1.2.3/32').bits).toBe(0x0a010203n);
    expect(parseCidr('2001:db8::/32').prefix).toBe(32);
  });

  it.each([
    ['', 'Invalid trusted proxy CIDR.'],
    ['10.0.0.0/8/9', 'Invalid trusted proxy CIDR.'],
    ['bad/8', 'Invalid trusted proxy address.'],
    ['10.0.0.0/33', 'Invalid trusted proxy prefix.'],
    ['10.0.0.0/-1', 'Invalid trusted proxy prefix.'],
    ['10.0.0.0/x', 'Invalid trusted proxy prefix.'],
  ])('rejects %j', (value, message) => {
    expect(() => parseCidr(value)).toThrow(message);
  });
});

describe('parseTrustedProxyCidrs', () => {
  it('returns no networks for an empty setting', () => {
    expect(parseTrustedProxyCidrs(undefined)).toEqual([]);
    expect(parseTrustedProxyCidrs('   ')).toEqual([]);
  });

  it('parses a comma-separated list and refuses an empty entry', () => {
    expect(parseTrustedProxyCidrs('10.0.0.0/8, 192.168.0.0/16')).toHaveLength(2);
    expect(() => parseTrustedProxyCidrs('10.0.0.0/8,')).toThrow('TRUST_PROXY_CIDRS contains an empty entry.');
    expect(() => parseTrustedProxyCidrs('10.0.0.0/8, ,192.168.0.0/16')).toThrow(
      'TRUST_PROXY_CIDRS contains an empty entry.',
    );
  });
});

describe('addressMatchesCidr and the trust predicate', () => {
  const ipv4Private = parseCidr('10.0.0.0/8');
  const ipv6Doc = parseCidr('2001:db8::/32');

  it('matches only addresses inside the network of the same family', () => {
    expect(addressMatchesCidr('10.9.8.7', ipv4Private)).toBe(true);
    expect(addressMatchesCidr('11.0.0.1', ipv4Private)).toBe(false);
    expect(addressMatchesCidr('2001:db8:1::5', ipv6Doc)).toBe(true);
    expect(addressMatchesCidr('2001:db9::5', ipv6Doc)).toBe(false);
    expect(addressMatchesCidr('2001:db8::5', ipv4Private)).toBe(false);
    expect(addressMatchesCidr('not-an-address', ipv4Private)).toBe(false);
  });

  it('trusts an address when any configured network contains it', () => {
    const trusted = createProxyTrustPredicate([ipv4Private, ipv6Doc]);
    expect(trusted('10.1.1.1')).toBe(true);
    expect(trusted('2001:db8::9')).toBe(true);
    expect(trusted('203.0.113.9')).toBe(false);
    expect(createProxyTrustPredicate([])('10.1.1.1')).toBe(false);
  });
});

describe('normalizeLimiterAddress', () => {
  it('keys IPv4 clients by their exact address', () => {
    expect(normalizeLimiterAddress('203.0.113.9')).toBe('v4:203.0.113.9');
    expect(normalizeLimiterAddress('::ffff:203.0.113.9')).toBe('v4:203.0.113.9');
  });

  it('keys IPv6 clients by their /64 prefix so one host cannot rotate addresses', () => {
    expect(normalizeLimiterAddress('2001:db8:1:2:3:4:5:6')).toBe('v6-64:20010db800010002');
    expect(normalizeLimiterAddress('2001:db8:1:2:ffff:ffff:ffff:ffff')).toBe('v6-64:20010db800010002');
  });

  it('returns nothing for an unusable address', () => {
    expect(normalizeLimiterAddress('unknown')).toBeUndefined();
  });
});
