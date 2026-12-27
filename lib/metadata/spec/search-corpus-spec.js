/*
 * Copyright 2026 John Coker for ThrustCurve.org
 * Licensed under the ISC License, https://opensource.org/licenses/ISC
 */
'use strict';

const corpus = require('./fixtures/search-corpus'),
      { manufacturers, motors } = require('./fixtures/search-motors.json'),
      { search } = require('./support/search');

describe("quick search corpus", function() {
  const names = list => list.map(m => `${m.manufacturer} ${m.designation}`);
  const find = text => names(search(text).motors);

  corpus.finds.forEach(([text, expected]) => {
    it(`finds the motors for "${text}"`, function() {
      expect(find(text)).toEqual(expected);
    });
  });

  corpus.counts.forEach(([text, expected]) => {
    it(`finds ${expected} motors for "${text}"`, function() {
      expect(find(text).length).toBe(expected);
    });
  });

  it("finds nothing for text that names no motor", function() {
    expect(corpus.findsNone.filter(text => find(text).length > 0)).toEqual([]);
  });

  it("finds exactly the motors with a common name", function() {
    const wrong = corpus.commonNames.filter(name => {
      const named = motors.filter(m => m.commonName === name || m.altName === name);
      return find(name).join() !== names(named).join();
    });
    expect(wrong).toEqual([]);
  });

  it("finds every motor by its designation", function() {
    const missed = motors.filter(m => !search(m.designation).motors.includes(m));
    expect(names(missed)).toEqual([]);
  });

  it("finds every motor by its designation with the alias of its manufacturer", function() {
    const missed = manufacturers.flatMap(({ abbrev, aliases }) => aliases.filter(alias => alias.length === 1)
      .flatMap(alias => motors.filter(m => m.manufacturer === abbrev && /^[A-O][0-9]/.test(m.designation))
        .map(m => `${alias} ${m.designation}`)
        .filter(text => !search(text).motors.some(m => m.manufacturer === abbrev))));
    expect(missed).toEqual([]);
  });

  it("finds the motors of every manufacturer named", function() {
    const expected = [...find('quest'), ...find('aerotech')].sort();
    ['quest aerotech', 'AeroTech by Quest', 'AT and Quest'].forEach(text => {
      expect(find(text).sort()).toEqual(expected);
      expect(search(text).ignored).toBeUndefined();
    });
    expect(find('Kosdon by AeroTech')).toEqual(find('KBA'));
  });

  it("finds the motors that one manufacturer makes for another", function() {
    [['Quest by AeroTech', 'Quest', 'AeroTech'], ['AMW by CTI', 'AMW', 'Cesaroni']].forEach(([text, brand, maker]) => {
      const made = motors.filter(m => m.manufacturer === brand && m.relatedMfr === maker);
      expect(made.length).toBeGreaterThan(0);
      expect(find(text)).toEqual(names(made));
    });
  });

  it("reports the words that a motor found by designation contradicts", function() {
    expect(search('H165R yellow').contradicted).toEqual(['yellow']);
    expect(search('H165R red').contradicted).toEqual([]);
  });

  it("finds every motor with a common name that has a delay, even if one designation has it too", function() {
    const wrong = motors
      .map(({ designation }) => /^[0-9]*([A-O][0-9.]+)-([0-9]+A?|P)$/.exec(designation))
      .filter(match => match != null && find(`${match[1]}-${match[2]}`).join() !== find(match[1]).join())
      .map(([designation]) => designation);
    expect(wrong).toEqual([]);
  });

  it("takes a letter that repeats the class as a manufacturer only if they have the motor", function() {
    const wrong = corpus.commonNames.filter(name => {
      const letter = name.match(/[A-O]/)[0], all = search(name).motors;
      const alias = manufacturers.find(({ aliases }) => aliases.includes(letter))?.abbrev;
      const theirs = all.filter(m => m.manufacturer === alias);
      return find(`${letter} ${name}`).join() !== names(theirs.length > 0 ? theirs : all).join();
    });
    expect(wrong).toEqual([]);
  });

  it("finds both meanings of a class and a number that is a thrust or diameter", function() {
    ['k 54', 'f 29', 'D 24', 'm 75', 'estes d 24', 'aerotech g 38 blue'].forEach(text => {
      const asName = text.replace(/\b([a-o]) /i, '$1'), asSize = text.replace(/([0-9]+)/, '$1mm');
      const both = [...find(asName), ...find(asSize)];
      expect(find(text).sort()).toEqual([...new Set(both)].sort());
    });
  });

  it("takes a Cesaroni product line as their motors of that diameter", function() {
    [24, 29, 38, 54, 75, 98].forEach(mm => {
      const all = find(`cesaroni ${mm}mm`);
      expect(all.length).toBeGreaterThan(0);
      [`Pro${mm}`, `pro ${mm}`, `PRO-${mm}`, `pro ${mm}mm`, `pro${mm} cti`, `cti pro ${mm}`]
        .forEach(text => expect(find(text)).toEqual(all));
    });
  });

  corpus.gaps.forEach(([text, same]) => {
    it(`does not yet take "${text}" as "${same}"`, function() {
      expect(find(same).length).toBeGreaterThan(0);
      expect(find(text)).not.toEqual(find(same));
    });
  });
});
