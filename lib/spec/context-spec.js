'use strict';

const context = require('../context');

describe('context', function() {
  it('is empty outside a run', function() {
    expect(context.getStore()).toBeUndefined();
    expect(context.get('req')).toBeUndefined();
  });

  it('returns the store inside a run', function() {
    const store = { req: { url: '/' } };
    const result = context.run(store, () => {
      expect(context.getStore()).toBe(store);
      expect(context.get('req')).toBe(store.req);
      expect(context.get('missing')).toBeUndefined();
      return 'done';
    });
    expect(result).toBe('done');
    expect(context.getStore()).toBeUndefined();
  });

  it('nests and restores', function() {
    context.run({ id: 1 }, () => {
      context.run({ id: 2 }, () => {
        expect(context.get('id')).toBe(2);
      });
      expect(context.get('id')).toBe(1);
    });
  });

  it('follows async work started in a run', function() {
    return context.run({ id: 3 }, () => new Promise(resolve => setTimeout(resolve, 1)).then(() => {
      expect(context.get('id')).toBe(3);
    }));
  });

  it('keeps concurrent runs apart', function() {
    function later(id, ms) {
      return context.run({ id }, () => new Promise(resolve => setTimeout(resolve, ms))
        .then(() => context.get('id')));
    }
    return Promise.all([later('a', 5), later('b', 1)]).then(ids => {
      expect(ids).toEqual(['a', 'b']);
    });
  });
});
