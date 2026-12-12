"use strict";

const mongoose = require('mongoose'),
      ids = require('..');

describe("ids", function() {
  const hex = 'abcdefabcdefabcdefabcdef',
        other = '012345678901234567890123',
        Doc = mongoose.models.IdsTest ||
              mongoose.model('IdsTest', new mongoose.Schema({ name: String }));

  describe("idString", function() {
    it("string", function() {
      expect(ids.idString(hex)).toBe(hex);
    });
    it("ObjectId", function() {
      expect(ids.idString(new mongoose.Types.ObjectId(hex))).toBe(hex);
    });
    it("Mongoose document", function() {
      const doc = new Doc({ _id: hex });
      expect(Object.hasOwn(doc, '_id')).toBe(false);
      expect(ids.idString(doc)).toBe(hex);
      expect(ids.idString(doc.toObject())).toBe(hex);
    });
    it("plain object", function() {
      expect(ids.idString({ _id: hex })).toBe(hex);
      expect(ids.idString({ _id: new mongoose.Types.ObjectId(hex) })).toBe(hex);
    });
    it("no ID", function() {
      expect(ids.idString()).toBeUndefined();
      expect(ids.idString(null)).toBeUndefined();
      expect(ids.idString({})).toBeUndefined();
      expect(ids.idString({ _id: {} })).toBeUndefined();
      expect(ids.idString(7)).toBeUndefined();
      expect(ids.idString([hex])).toBeUndefined();
    });
  });

  describe("sameId", function() {
    it("strings", function() {
      expect(ids.sameId(hex, hex)).toBe(true);
      expect(ids.sameId(hex, other)).toBe(false);
    });
    it("separate ObjectIds with the same value", function() {
      const a = new mongoose.Types.ObjectId(hex), b = new mongoose.Types.ObjectId(hex);
      expect(a == b).toBe(false);
      expect(ids.sameId(a, b)).toBe(true);
      expect(ids.sameId(a, hex)).toBe(true);
      expect(ids.sameId(a, new mongoose.Types.ObjectId())).toBe(false);
    });
    it("Mongoose documents", function() {
      const doc = new Doc({ _id: hex });
      expect(ids.sameId(doc, hex)).toBe(true);
      expect(ids.sameId(new mongoose.Types.ObjectId(hex), doc)).toBe(true);
      expect(ids.sameId(doc, new Doc({ _id: hex }))).toBe(true);
      expect(ids.sameId(doc, { _id: hex })).toBe(true);
      expect(ids.sameId(doc, new Doc())).toBe(false);
    });
    it("no ID never matches", function() {
      expect(ids.sameId(undefined, undefined)).toBe(false);
      expect(ids.sameId(null, hex)).toBe(false);
      expect(ids.sameId(hex, undefined)).toBe(false);
      expect(ids.sameId({}, {})).toBe(false);
      expect(ids.sameId({ name: 'x' }, { name: 'x' })).toBe(false);
      expect(ids.sameId(7, 7)).toBe(false);
    });
  });
});
