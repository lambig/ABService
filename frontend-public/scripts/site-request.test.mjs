import { expect, test, vi } from 'vitest';

const { listSiteContents } = vi.hoisted(() => ({ listSiteContents: vi.fn() }));
vi.mock('../src/lib/api/client', () => ({ listSiteContents }));
const { siteName, copyrightHolder, showsArtistName } = await import('../src/lib/site/site');

const values = (name, artist = 'Artist') => [
  { key: 'site.name', content: name, contentFormat: 'PLAIN_TEXT' },
  { key: 'site.artist', content: artist, contentFormat: 'PLAIN_TEXT' },
];

test.each([1, 100])(
  'a page with %i cards shares one pending and completed site request',
  async (count) => {
    listSiteContents.mockReset();
    const pending = Promise.withResolvers();
    listSiteContents.mockReturnValueOnce(pending.promise);
    const request = new Request('https://example.test/albums');
    const cards = Array.from({ length: count }, () => showsArtistName(request, 'Artist'));
    const name = siteName(request);
    const copyright = copyrightHolder(request);
    expect(listSiteContents).toHaveBeenCalledTimes(1);
    pending.resolve(values('Before'));
    expect(await Promise.all(cards)).toEqual(Array.from({ length: count }, () => false));
    expect(await name).toBe('Before');
    expect(await copyright).toBeUndefined();
    expect(await siteName(request)).toBe('Before');
    expect(listSiteContents).toHaveBeenCalledTimes(1);

    listSiteContents.mockResolvedValueOnce(values('After', 'Changed artist'));
    const next = new Request(request.url);
    expect(await siteName(next)).toBe('After');
    expect(await showsArtistName(next, 'Artist')).toBe(true);
    expect(listSiteContents).toHaveBeenCalledTimes(2);
  },
);

test('overlapping renders for the same URL keep their responses separate', async () => {
  listSiteContents.mockReset();
  const first = Promise.withResolvers();
  const second = Promise.withResolvers();
  listSiteContents.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
  const a = new Request('https://example.test/albums');
  const b = new Request(a.url);
  const aName = siteName(a);
  const bName = siteName(b);
  second.resolve(values('Second'));
  expect(await bName).toBe('Second');
  first.resolve(values('First'));
  expect(await aName).toBe('First');
  expect(await siteName(a)).toBe('First');
  expect(await siteName(b)).toBe('Second');
  expect(listSiteContents).toHaveBeenCalledTimes(2);
});

test('a failed page shares the failure but the next request can recover', async () => {
  listSiteContents.mockReset();
  listSiteContents
    .mockRejectedValueOnce(new Error('unavailable'))
    .mockResolvedValueOnce(values('Recovered'));
  const request = new Request('https://example.test/albums');
  await expect(siteName(request)).rejects.toThrow('unavailable');
  await expect(copyrightHolder(request)).rejects.toThrow('unavailable');
  expect(listSiteContents).toHaveBeenCalledTimes(1);
  expect(await siteName(new Request(request.url))).toBe('Recovered');
  expect(listSiteContents).toHaveBeenCalledTimes(2);
});
