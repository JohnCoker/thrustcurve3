"use strict";

const number = require("../number");

describe("number", function() {
  it("isInt", function() {
    expect(number.isInt("")).toBe(false);
    expect(number.isInt("0")).toBe(true);
    expect(number.isInt("1000")).toBe(true);
    expect(number.isInt("-1")).toBe(true);
    expect(number.isInt("01")).toBe(true);
    expect(number.isInt("01.")).toBe(false);
    expect(number.isInt("1.")).toBe(false);
    expect(number.isInt("1.01")).toBe(false);
    expect(number.isInt("010")).toBe(true);
  });
  it("isNonNegInt", function() {
    expect(number.isNonNegInt("")).toBe(false);
    expect(number.isNonNegInt("0")).toBe(true);
    expect(number.isNonNegInt("1000")).toBe(true);
    expect(number.isNonNegInt("-1")).toBe(false);
    expect(number.isNonNegInt("01")).toBe(true);
    expect(number.isNonNegInt("01.")).toBe(false);
    expect(number.isNonNegInt("1.")).toBe(false);
    expect(number.isNonNegInt("1.01")).toBe(false);
    expect(number.isNonNegInt("010")).toBe(true);
  });
  it("isPosInt", function() {
    expect(number.isPosInt("")).toBe(false);
    expect(number.isPosInt("0")).toBe(false);
    expect(number.isPosInt("1000")).toBe(true);
    expect(number.isPosInt("-1")).toBe(false);
    expect(number.isPosInt("01")).toBe(true);
    expect(number.isPosInt("01.")).toBe(false);
    expect(number.isPosInt("1.")).toBe(false);
    expect(number.isPosInt("1.01")).toBe(false);
    expect(number.isPosInt("010")).toBe(true);
  });
  it("isNumber", function() {
    expect(number.isNumber("")).toBe(false);
    expect(number.isNumber("0")).toBe(true);
    expect(number.isNumber("1000")).toBe(true);
    expect(number.isNumber("-1")).toBe(true);
    expect(number.isNumber("01")).toBe(true);
    expect(number.isNumber("01.")).toBe(true);
    expect(number.isNumber("1.")).toBe(true);
    expect(number.isNumber("1.01")).toBe(true);
    expect(number.isNumber(".0")).toBe(true);
    expect(number.isNumber(".01")).toBe(true);
    expect(number.isNumber(".")).toBe(false);
    expect(number.isNumber("064.9091")).toBe(true);
  });
  it("isNonNegNumber", function() {
    expect(number.isNonNegNumber("")).toBe(false);
    expect(number.isNonNegNumber("0")).toBe(true);
    expect(number.isNonNegNumber("1000")).toBe(true);
    expect(number.isNonNegNumber("-1")).toBe(false);
    expect(number.isNonNegNumber("-0.5")).toBe(false);
    expect(number.isNonNegNumber("-.5")).toBe(false);
    expect(number.isNonNegNumber("1.")).toBe(true);
    expect(number.isNonNegNumber("1.01")).toBe(true);
    expect(number.isNonNegNumber(".01")).toBe(true);
    expect(number.isNonNegNumber(".")).toBe(false);
    expect(number.isNonNegNumber("1e3")).toBe(false);
  });
  it("rejects null and undefined", function() {
    ['isInt', 'isNonNegInt', 'isPosInt', 'isNumber', 'isNonNegNumber'].forEach(f => {
      expect([f, number[f](null)]).toEqual([f, false]);
      expect([f, number[f](undefined)]).toEqual([f, false]);
    });
    expect(number.parseNumber(null)).toBeNaN();
  });
  it("parseNumber", function() {
    expect(number.parseNumber("")).toBeNaN();
    expect(number.parseNumber("0")).toBe(0);
    expect(number.parseNumber("1000")).toBe(1000);
    expect(number.parseNumber("-1")).toBe(-1);
    expect(number.parseNumber("01")).toBe(1);
    expect(number.parseNumber("01.")).toBe(1.0);
    expect(number.parseNumber("1.")).toBe(1.0);
    expect(number.parseNumber("1.01")).toBe(1.01);
    expect(number.parseNumber(".0")).toBe(0);
    expect(number.parseNumber(".01")).toBe(0.01);
    expect(number.parseNumber(".")).toBeNaN();
    expect(number.parseNumber("064.9091")).toBe(64.9091);
    expect(number.parseNumber(64.9091)).toBe(64.9091);
  });
  it("toFixed", function() {
    expect(number.toFixed(33)).toBe("33");
    expect(number.toFixed(33.4)).toBe("33");
    expect(number.toFixed(33.5)).toBe("34");
    expect(number.toFixed(33.6)).toBe("34");
    expect(number.toFixed(33.654321)).toBe("34");
    expect(number.toFixed(1.23e6)).toBe("1230000");
    expect(number.toFixed(33, 0)).toBe("33");
    expect(number.toFixed(33.4, 0)).toBe("33");
    expect(number.toFixed(33.5, 0)).toBe("34");
    expect(number.toFixed(33.6, 0)).toBe("34");
    expect(number.toFixed(33.654321, 0)).toBe("34");
    expect(number.toFixed(1.23e6)).toBe("1230000");
    expect(number.toFixed(33.0, 1)).toBe("33.0");
    expect(number.toFixed(33.44, 1)).toBe("33.4");
    expect(number.toFixed(33.55, 1)).toBe("33.6");
    expect(number.toFixed(33.61, 1)).toBe("33.6");
    expect(number.toFixed(33.66, 1)).toBe("33.7");
    expect(number.toFixed(33.654321, 1)).toBe("33.7");
    expect(number.toFixed(1.23e6, 1)).toBe("1230000.0");
    expect(number.toFixed(33, -1)).toBe("33");
    expect(number.toFixed(33.4, -1)).toBe("33.4");
    expect(number.toFixed(33.5, -1)).toBe("33.5");
    expect(number.toFixed(33.6, -1)).toBe("33.6");
    expect(number.toFixed(33.44, -1)).toBe("33.44");
    expect(number.toFixed(33.55, -1)).toBe("33.55");
    expect(number.toFixed(33.61, -1)).toBe("33.61");
    expect(number.toFixed(33.66, -1)).toBe("33.66");
    expect(number.toFixed(33.654321, -1)).toBe("33.65");
    expect(number.toFixed(1.23e6, -1)).toBe("1230000");
    // negative d picks the digits from the magnitude and drops trailing zeros
    expect(number.toFixed(-1234.5, -1)).toBe("-1235");
    expect(number.toFixed(150.25, -1)).toBe("150.3");
    expect(number.toFixed(150, -1)).toBe("150");
    expect(number.toFixed(5.12345, -1)).toBe("5.123");
    expect(number.toFixed(5.1, -1)).toBe("5.1");
    expect(number.toFixed(5, -1)).toBe("5");
    expect(number.toFixed(0.123456, -1)).toBe("0.1235");
    expect(number.toFixed(-0.5, -1)).toBe("-0.5");
    expect(number.toFixed(0.1 + 0.2)).toBe("0");
    expect(number.toFixed(0.1 + 0.2, 0)).toBe("0");
    expect(number.toFixed(0.1 + 0.2, 1)).toBe("0.3");
    expect(number.toFixed(0.1 + 0.2, 2)).toBe("0.30");
    expect(number.toFixed(0.1 + 0.2, 3)).toBe("0.300");
    expect(number.toFixed(NaN)).toBe("");
    expect(number.toFixed(Infinity)).toBe("");
    expect(number.toFixed('x')).toBe("");
  });

  it("round", function() {
    expect(number.round(2.66666666666667, 3)).toBe(2.667);
    expect(number.round(0.284, 3)).toBe(0.284);
    expect(number.round(0.0379 * 1000, 2)).toBe(37.9);
    expect(number.round(0, 2)).toBe(0);
    expect(number.round(12345.678, 1)).toBe(12345.7);
    // halves that multiplying by a power of ten puts just below
    expect(number.round(1.005, 2)).toBe(1.01);
    expect(number.round(0.145, 2)).toBe(0.15);
    expect(number.round(0.5005, 3)).toBe(0.501);
    expect(number.round(-2.5, 0)).toBe(-3);
    expect(number.round(undefined, 2)).toBeUndefined();
    expect(number.round(NaN, 2)).toBeUndefined();
  });

  it("formatFixed", function() {
    expect(number.formatFixed(1234.5, 2)).toBe('1234.50');
    expect(number.formatFixed(1234.5, 2, true)).toBe('1,234.50');
    expect(number.formatFixed(1234.5, 0, true)).toBe('1,235');
  });

  it("trimZeros", function() {
    expect(number.trimZeros('1.500')).toBe('1.5');
    expect(number.trimZeros('1.000')).toBe('1.0');
    expect(number.trimZeros('100')).toBe('100');
  });

  it("toFracMM", function() {
    // multiplying by 1000 gives 11.129999999999999
    expect(number.toFracMM(0.01113)).toBe(11.13);
    expect(number.toFracMM(0.0127)).toBe(12.7);
    expect(number.toFracMM(0)).toBeUndefined();
    expect(number.toFracMM(undefined)).toBeUndefined();
    expect(number.toFracMM(NaN)).toBeUndefined();
  });

  it("fromFracMM", function() {
    expect(number.fromFracMM(11.13)).toBe(0.01113);
    expect(number.fromFracMM(4.784)).toBe(0.00478);
  });

  it("toCC", function() {
    // multiplying by 1000000 gives 184.99999999999997
    expect(number.toCC(0.000185)).toBe(185);
    expect(number.toCC(0.0032)).toBe(3200);
    expect(number.toCC(0)).toBeUndefined();
    expect(number.toCC(undefined)).toBeUndefined();
    expect(number.toCC(NaN)).toBeUndefined();
  });

  it("fromCC", function() {
    expect(number.fromCC(185)).toBe(0.000185);
    expect(number.fromCC(440.04)).toBe(0.00044);
  });
});
