"use strict";

const xlsx = require('xlsx-style'),
      units = require('../../../lib/units'),
      spreadsheet = require('..');

describe("spreadsheet", function() {
  describe("Worksheet", function() {
    var sheet;
    it("is defined", function() {
      expect(typeof spreadsheet.Worksheet).toBe('function');
    });
    it("new", function() {
      sheet = new spreadsheet.Worksheet('sheet1');
      expect(typeof sheet).toBe('object');
      expect(sheet.name).toBe('sheet1');
    });
    it("setLabel", function() {
      sheet.setLabel(0, 0, 'Value');
      sheet.setLabel(0, 1, 'Value', 'mmt');
      sheet.setLabel(0, 2, 'Value', 'duration');
      sheet.setLabel(0, 3, 'Value', 'length');
      sheet.setLabel(0, 4, 'Value', 'mass');
    });
    it("setLabel", function() {
      sheet.setString(1, 0, 'String');
    });
    it("setNumber", function() {
      sheet.setNumber(2, 0, 0);
      sheet.setNumber(2, 1, 0/0);
      sheet.setNumber(2, 2, 1);
      sheet.setNumber(2, 3, 1.23456);
    });
    it("setUnit", function() {
      sheet.setUnit(3, 0, 0, 'length');
      sheet.setUnit(3, 1, 0/0, 'length');
      sheet.setUnit(3, 2, 1, 'length');
      sheet.setUnit(3, 3, 1.23456, 'length');
      sheet.setUnit(3, 4, 0.098, 'mmt');
      sheet.setUnit(3, 5, 7.567, 'duration');
    });
    it("setDate", function() {
      sheet.setDate(4, 0, new Date());
      sheet.setDate(4, 1, undefined);
    });
  });

  describe("Workbook", function() {
    var book;
    it("is defined", function() {
      expect(typeof spreadsheet.Workbook).toBe('function');
    });
    it("new, empty", function() {
      book = new spreadsheet.Workbook();
      expect(typeof book).toBe('object');
      expect(book.sheets).toEqual([]);
      expect(book.mimeType).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    });
    it("new, options", function() {
      var sheet = new spreadsheet.Worksheet('sheet1');
      book = new spreadsheet.Workbook({
        sheets: [sheet]
      });
      expect(typeof book).toBe('object');
      expect(book.sheets).toEqual([sheet]);
      expect(book.mimeType).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    });
  });

  describe("produce", function() {
    function motorSheet() {
      const sheet = new spreadsheet.Worksheet('Motors');
      sheet.setLabel(0, 0, 'Name');
      sheet.setLabel(0, 1, 'Diameter', 'mmt');
      sheet.setLabel(0, 2, 'Burn', 'duration');
      sheet.setLabel(0, 3, 'Mass', 'mass');
      sheet.setString(1, 0, 'F15');
      sheet.setString(1, 9, '');
      sheet.setUnit(1, 1, 0.029, 'mmt');
      sheet.setUnit(1, 2, 3.456, 'duration');
      sheet.setUnit(1, 3, 0.1, 'mass');
      sheet.setNumber(1, 4, 2, 0);
      sheet.setNumber(1, 8, NaN);
      sheet.setDate(2, 0, new Date('2026-01-02T00:00:00Z'));
      return sheet;
    }

    it("sheet cells, range, and widths", function() {
      const sheet = motorSheet();
      sheet.setColWidths(10, 8);
      const cells = sheet.produce();
      // blank strings and NaN leave no cell and do not widen the range
      expect(cells['!ref']).toBe('A1:E3');
      expect(cells['!cols']).toEqual([{ wch: 10 }, { wch: 8 }]);
      expect(cells.A1).toEqual({ t: 's', v: 'Name' });
      expect(cells.B1.v).toBe('Diameter (mm)');
      expect(cells.C1.v).toBe('Burn (s)');
      expect(cells.D1.v).toBe('Mass (' + units.getUnitPref('mass').label + ')');
      // MMT diameters drop trailing zeros and have no fixed format
      expect(cells.B2.w).toBe('29');
      expect(cells.B2.s).toBeUndefined();
      expect(cells.C2.w).toBe('3.5');
      expect(cells.C2.s).toEqual({ numFmt: '0.0' });
      expect(cells.E2.s).toEqual({ numFmt: '0' });
      expect(cells.A3.t).toBe('d');
      expect(cells.J2).toBeUndefined();
      expect(cells.I2).toBeUndefined();
    });

    it("widths as an array", function() {
      const sheet = new spreadsheet.Worksheet('Two');
      sheet.setString(0, 0, 'x');
      sheet.setColWidths([5, 6]);
      expect(sheet.produce()['!cols']).toEqual([{ wch: 5 }, { wch: 6 }]);
    });

    it("no widths unless set", function() {
      const sheet = new spreadsheet.Worksheet('Three');
      sheet.setString(0, 0, 'x');
      expect(sheet.produce()['!cols']).toBeUndefined();
    });

    it("workbook reads back", function() {
      const book = new spreadsheet.Workbook();
      book.addSheet(motorSheet());
      const two = new spreadsheet.Worksheet('Two');
      two.setString(0, 0, 'x');
      book.addSheet(two);
      expect(book.sheets.map(s => s.name)).toEqual(['Motors', 'Two']);

      const wb = xlsx.read(book.produce(), { type: 'binary' });
      expect(wb.SheetNames).toEqual(['Motors', 'Two']);
      const motors = wb.Sheets.Motors;
      expect(motors['!ref']).toBe('A1:E3');
      expect(motors.A2.v).toBe('F15');
      expect(motors.B2).toEqual(jasmine.objectContaining({ t: 'n', v: 29 }));
      expect(motors.C2.v).toBeCloseTo(3.456, 6);
      expect(motors.E2.v).toBe(2);
      // dates are stored as Excel day numbers
      expect(motors.A3.v).toBe(46024);
      expect(wb.Sheets.Two.A1.v).toBe('x');
    });

    it("sheets setter copies an array and ignores anything else", function() {
      const sheet = new spreadsheet.Worksheet('One');
      const list = [sheet];
      const book = new spreadsheet.Workbook();
      book.sheets = list;
      list.push(sheet);
      expect(book.sheets.length).toBe(1);
      book.sheets = 'bad';
      expect(book.sheets).toEqual([]);
      expect(new spreadsheet.Workbook({ sheets: 'bad' }).sheets).toEqual([]);
    });
  });
});
