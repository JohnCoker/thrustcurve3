"use strict";

const units = require('../../../lib/units'),
      csv = require('..');

describe("csv", function() {
  describe("empty", function() {
    var file;
    it("create", function() {
      file = new csv.File();
    });
    it("produce", function() {
      expect(file.produce()).toBe('');
    });
  });
  describe("header labels", function() {
    var file;
    it("create", function() {
      file = new csv.File();
      file.colLabel("Name");
      file.colLabel("MMT", 'mmt');
      file.colLabel("Time", 'duration');
      file.colLabel("Speed", 'velocity');
    });
    it("produce", function() {
      expect(file.produce()).toBe('Name,"MMT (mm)","Time (s)","Speed (m/s)"\r\n');
    });
  });
  describe("row-wise", function() {
    var file;
    it("create", function() {
      file = new csv.File();
      file.row(["Name", "Age"]);
      file.row(["Sam", 27]);
      file.row(["Nell", 28]);
    });
    it("produce", function() {
      expect(file.produce()).toBe('Name,Age\r\nSam,27\r\nNell,28\r\n');
    });
  });
  describe("column-wise", function() {
    var file;
    it("create", function() {
      file = new csv.File();
      file.col("Name");
      file.col("Age");
      file.row();

      file.col("Sam");
      file.col(27);
      file.row();

      file.col("Nell");
      file.col(28);
      file.row();
    });
    it("produce", function() {
      expect(file.produce()).toBe('Name,Age\r\nSam,27\r\nNell,28\r\n');
    });
  });
  describe("numbers and units", function() {
    var file;
    it("create", function() {
      file = new csv.File();
      file.row(["Name", "Age", "Speed"]);

      file.col("Sam");
      file.colNumber(27);
      file.colUnit(4, 'velocity');
      file.row();

      file.col("Nell");
      file.colNumber(28);
      file.colUnit(3.7654321, 'velocity');
      file.row();
    });
    it("produce", function() {
      expect(file.produce()).toBe('Name,Age,Speed\r\nSam,27,4.0\r\nNell,28,3.8\r\n');
    });
  });

  describe("quoting", function() {
    it("doubles every quote", function() {
      const file = new csv.File();
      file.row(['say "a" or "b"', 'plain']);
      expect(file.produce()).toBe('"say ""a"" or ""b""",plain\r\n');
    });

    it("quotes commas and whitespace, not plain values", function() {
      const file = new csv.File();
      file.row(['a,b', 'two words', 'tab\there', 'line\nbreak', 'x', 7, null, undefined, '']);
      expect(file.produce()).toBe('"a,b","two words","tab\there","line\nbreak",x,7,,,\r\n');
    });
  });

  describe("rows and columns", function() {
    it("mime type", function() {
      expect(new csv.File().mimeType).toBe('text/csv');
      expect(csv.CSV).toBe('text/csv');
    });

    it("a row after loose columns starts a new line", function() {
      const file = new csv.File();
      file.col('a');
      file.col('b');
      file.row(['c']);
      file.col('d');
      expect(file.produce()).toBe('a,b\r\nc\r\nd\r\n');
    });

    it("an empty row is a blank line", function() {
      const file = new csv.File();
      file.row([]);
      file.row();
      file.row(['x']);
      expect(file.produce()).toBe('\r\n\r\nx\r\n');
    });

    it("empty columns", function() {
      const file = new csv.File();
      file.col('a');
      file.emptyCols(3);
      file.col('b');
      expect(file.produce()).toBe('a,,,,b\r\n');
    });
  });

  describe("labels and units", function() {
    it("labels name the unit", function() {
      const file = new csv.File();
      file.colLabel('Name');
      file.colLabel('Diameter', 'mmt');
      file.colLabel('Burn', 'duration');
      file.colLabel('Mass', 'mass');
      expect(file.produce()).toBe('Name,"Diameter (mm)","Burn (s)","Mass (' + units.getUnitPref('mass').label + ')"\r\n');
    });

    it("values convert to the unit", function() {
      const file = new csv.File();
      file.colUnit(0.029, 'mmt');
      file.colUnit(3.456, 'duration');
      file.colUnit(0.1, 'mass');
      const mass = units.getUnitPref('mass');
      expect(file.produce()).toBe('29,3.5,' + Number(mass.fromMKS(0.1).toFixed(mass.digits)) + '\r\n');
    });

    it("values that are not numbers are blank", function() {
      const file = new csv.File();
      file.colUnit(NaN, 'mass');
      file.colUnit('x', 'mmt');
      file.colNumber(Infinity, 2);
      file.colNumber(undefined);
      file.colNumber(1.25, 1);
      expect(file.produce()).toBe(',,,,1.3\r\n');
    });
  });
});
