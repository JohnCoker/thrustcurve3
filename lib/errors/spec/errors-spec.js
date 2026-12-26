"use strict";

const errors = require("../errors");

describe("errors", function() {
  describe("format", function() {
    it("code only", function() {
      expect(errors.format(errors.DATA_FILE_EMPTY)).toBe('error 102');
    });
    it("message", function() {
      expect(errors.format(errors.DATA_FILE_EMPTY, "no stuff")).toBe('no stuff');
    });
    it("message w/ param", function() {
      expect(errors.format(errors.DATA_FILE_FORMAT, "bad stuff in {1}", "foo.txt")).toBe('bad stuff in foo.txt');
    });
    it("message w/ params", function() {
      expect(errors.format(errors.DATA_FILE_FORMAT, "bad stuff in {1}, line {2}", "foo.txt", 17)).toBe('bad stuff in foo.txt, line 17');
    });
  });
  describe("print", function() {
    it("invalid code", function() {
      expect(function() {
        errors.print(errors.NOT_AN_ERROR);
      }).toThrowError('missing error code');
    });
    it("no message", function() {
      expect(function() {
        errors.print(errors.DATA_FILE_EMPTY);
      }).toThrowError('missing error message');
    });
    it("missing param index", function() {
      expect(function() {
        errors.print(errors.DATA_FILE_EMPTY, "empty file {}", "foo.txt");
      }).toThrowError('invalid message parameters: empty file {}');
    });
    it("invalid param index", function() {
      expect(function() {
        errors.print(errors.DATA_FILE_EMPTY, "empty file {0}", "foo.txt");
      }).toThrowError('invalid message parameters: empty file {0}');
      expect(function() {
        errors.print(errors.DATA_FILE_EMPTY, "empty file {x}", "foo.txt");
      }).toThrowError('invalid message parameters: empty file {x}');
      expect(function() {
        errors.print(errors.DATA_FILE_EMPTY, "empty file {1}, line {2}", "foo.txt");
      }).toThrowError('invalid message parameter: {2}');
    });
  });
  describe("throw", function() {
    it("error", function() {
      expect(function() {
        errors.throw(errors.DATA_FILE_EMPTY, 'no data for {1}', 'stuff');
      }).toThrowError('error occurred');
    });
    it("validation", function() {
      expect(function() {
        errors.throw(errors.DATA_FILE_EMPTY, 'no data for {1}');
      }).toThrowError('invalid message parameter: {1}');
    });
  });
  describe("ignore", function() {
    it("error", function() {
      const error = errors.ignore;
      expect(function() {
        error(errors.DATA_FILE_EMPTY, 'no data for {1}', 'stuff');
      }).not.toThrow();
      expect(error.hasErrors()).toBe(false);
      expect(error.errorCount()).toBe(0);
    });
  });
  describe("Collector", function() {
    let c;
    it("construct", function() {
      expect(function() {
        c = errors.Collector();
      }).not.toThrow();
      expect(c).toBeDefined();
      expect(typeof c).toBe('function');
    });
    it("empty", function() {
      expect(c.hasErrors()).toBe(false);
      expect(c.errorCount()).toBe(0);
      expect(c.lastError()).toBeUndefined();
    });
    it("code only", function() {
      expect(function() {
        c(errors.DATA_FILE_EMPTY);
      }).not.toThrow();
      expect(c.hasErrors()).toBe(true);
      expect(c.errorCount()).toBe(1);
      expect(c.lastError().code).toBe(errors.DATA_FILE_EMPTY);
      expect(c.lastError().message).toBe('error 102');
    });
    it("message", function() {
      expect(function() {
        c(errors.DATA_FILE_EMPTY, "no stuff");
      }).not.toThrow();
      expect(c.errorCount()).toBe(2);
      expect(c.lastError().code).toBe(errors.DATA_FILE_EMPTY);
      expect(c.lastError().message).toBe('no stuff');
    });
    it("message w/ param", function() {
      expect(function() {
        c(errors.DATA_FILE_FORMAT, "bad stuff in {1}", "foo.txt");
      }).not.toThrow();
      expect(c.errorCount()).toBe(3);
      expect(c.lastError().code).toBe(errors.DATA_FILE_FORMAT);
      expect(c.lastError().message).toBe('bad stuff in foo.txt');
    });
    it("message w/ params", function() {
      expect(function() {
        c(errors.DATA_FILE_FORMAT, "bad stuff in {1}, line {2}", "foo.txt", 17);
      }).not.toThrow();
      expect(c.errorCount()).toBe(4);
      expect(c.lastError().code).toBe(errors.DATA_FILE_FORMAT);
      expect(c.lastError().message).toBe('bad stuff in foo.txt, line 17');
    });
    it("reset", function() {
      expect(function() {
        c.reset();
      }).not.toThrow();
      expect(c.hasErrors()).toBe(false);
      expect(c.errorCount()).toBe(0);
      expect(c.lastError()).toBeUndefined();
    });
  });

  describe("warnings", function() {
    it("Collector keeps warnings in order but does not count them as errors", function() {
      const c = errors.Collector();
      errors.warn(c, errors.INVALID_POINTS, 'point {1} late', 3);
      expect(c.hasErrors()).toBe(false);
      expect(c.errorCount()).toBe(0);
      expect(c.hasWarnings()).toBe(true);
      expect(c.warningCount()).toBe(1);
      c(errors.MISSING_POINTS, 'no points');
      c.warning(errors.INVALID_POINTS, 'another');
      expect(c.errors).toEqual([
        { code: errors.INVALID_POINTS, message: 'point 3 late', warning: true },
        { code: errors.MISSING_POINTS, message: 'no points' },
        { code: errors.INVALID_POINTS, message: 'another', warning: true },
      ]);
      expect(c.hasErrors()).toBe(true);
      expect(c.errorCount()).toBe(1);
      expect(c.warningCount()).toBe(2);
    });

    it("throw does not throw for a warning", function() {
      spyOn(console, 'error');
      expect(() => errors.warn(errors.throw, errors.INVALID_POINTS, 'late')).not.toThrow();
      expect(console.error).toHaveBeenCalledWith('(warning 105) late');
    });

    it("print labels a warning", function() {
      spyOn(console, 'error');
      errors.warn(errors.print, errors.INVALID_POINTS, 'late {1}', 'x');
      expect(console.error).toHaveBeenCalledWith('(warning 105) late x');
    });

    it("ignore drops a warning", function() {
      expect(() => errors.warn(errors.ignore, errors.INVALID_POINTS, 'late')).not.toThrow();
      expect(errors.ignore.hasWarnings()).toBe(false);
      expect(errors.ignore.warningCount()).toBe(0);
    });

    it("shows objects as JSON", function() {
      const bare = Object.assign(Object.create(null), { a: ['1'] });
      [bare, { toString: 1 }, ['a', { toString: 1 }]].forEach(v => {
        expect(errors.format(errors.INVALID_POINTS, 'bad "{1}"', v)).toBe(`bad "${JSON.stringify(v)}"`);
      });
    });

    it("a plain error function gets a warning as an error", function() {
      const calls = [];
      errors.warn((code, msg, arg) => calls.push([code, msg, arg]), errors.INVALID_POINTS, 'late {1}', 2);
      expect(calls).toEqual([[errors.INVALID_POINTS, 'late {1}', 2]]);
    });
  });
});
