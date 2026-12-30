import { WayBack } from './way-back';

const page = (url: string) => ({ url, label: url });

describe('WayBack', () => {
  let way: WayBack;
  beforeEach(() => (way = new WayBack()));

  it('leads to the page one came from, with its filters', () => {
    way.went(page('/home?only=broken'), '/api/claims');
    expect(way.last?.url).toBe('/home?only=broken');
  });

  it('knows nothing on the first page', () => {
    way.went(null, '/keys');
    expect(way.last).toBeNull();
  });

  it('going back by the link does not lead forward again', () => {
    way.went(page('/home'), '/keys');
    way.went(page('/keys'), '/keys/7');
    way.went(page('/keys/7'), '/keys?tab=all');
    expect(way.last?.url).toBe('/home');
  });

  it('a tab or a filter in the address is the same page', () => {
    way.went(page('/home'), '/keys/7');
    way.went(page('/keys/7'), '/keys/7?tab=calls');
    expect(way.last?.url).toBe('/home');
  });

  it('going up to a list does not lead back into the record', () => {
    way.went(page('/home'), '/keys/7');
    way.went(page('/keys/7'), '/keys');
    expect(way.last?.url).toBe('/home');
  });

  it('back in the browser to a page before all this forgets', () => {
    way.went(page('/keys'), '/roles/1');
    way.went(page('/roles/1'), '/users', { back: true });
    expect(way.last).toBeNull();
  });

  it('two records that name each other do not pile up', () => {
    way.went(page('/keys/7'), '/roles/1');
    way.went(page('/roles/1'), '/keys/7');
    expect(way.last).toBeNull();
  });
});
