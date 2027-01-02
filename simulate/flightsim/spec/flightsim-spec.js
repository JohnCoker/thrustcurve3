"use strict";

const errors = require("../../../lib/errors"),
    analyze = require("../../analyze"),
    parsers = require("../../parsers"),
    flightsim = require("..");

describe("flightsim", function() {
  describe("params", function() {
    it("DefaultConditions", function() {
      const conds = flightsim.DefaultConditions;
      expect(conds).toBeDefined();
      expect(conds.temp).toBeCloseTo(20, 3);
      expect(conds.baseAlt).toBeCloseTo(0, 3);
    });
    describe("calculateParams", function() {
      it("MSL, 20℃", function() {
        let params;
        expect(function() {
          params = flightsim.calculateParams(0, 20);
        }).not.toThrow();
        expect(params).toBeDefined();
        expect(params.G).toBeCloseTo(flightsim.GravityMSL, 3);
        expect(params.rho).toBeCloseTo(flightsim.RhoMSL, 3);
      });
      it("Black Rock", function() {
        let params;
        expect(function() {
          params = flightsim.calculateParams(1207, 25);
        }).not.toThrow();
        expect(params).toBeDefined();
        expect(params.G).toBeCloseTo(9.803, 3);
        expect(params.rho).toBeCloseTo(1.024, 3);
      });
      it("lapse above the ground", function() {
        const ground = flightsim.calculateParams(0, 20);
        expect(ground.a).toBeCloseTo(343.2, 1);
        // 3km up, the air is 19.5℃ colder than the ground
        const aloft = flightsim.calculateParams(3000, 20, 0);
        const noLapse = flightsim.calculateParams(3000, 20);
        expect(aloft.rho / noLapse.rho).toBeCloseTo(293.15 / 273.65, 6);
        expect(aloft.a).toBeCloseTo(331.6, 1);
        expect(noLapse.a).toBeCloseTo(ground.a, 9);
        // bounded at the tropopause
        expect(flightsim.calculateParams(11000, -50, 0).a).toBeCloseTo(Math.sqrt(1.4 * 287.05 * 213.15), 6);
      });
    });
  });

  describe("motorInitialMass", function() {
    it("both", function() {
      const m = {
        totalWeight: 0.1,
        propellantWeight: 0.04
      };
      expect(flightsim.motorInitialMass(m)).toBe(0.1);
    });
    it("total only", function() {
      const m = {
        totalWeight: 0.1
      };
      expect(flightsim.motorInitialMass(m)).toBe(0.1);
    });
    it("propellant only", function() {
      const m = {
        propellantWeight: 0.04
      };
      expect(flightsim.motorInitialMass(m)).toBeCloseTo(0.08, 4);
    });
    it("propellant and burnout", function() {
      const m = {
        propellantWeight: 0.04,
        burnoutWeight: 0.055
      };
      expect(flightsim.motorInitialMass(m)).toBeCloseTo(0.095, 4);
    });
    it("neither", function() {
      const m = {};
      expect(flightsim.motorInitialMass(m)).toBe(0.0);
    });
  });
  describe("motorBurnoutMass", function() {
    it("both", function() {
      const m = {
        totalWeight: 0.1,
        propellantWeight: 0.04
      };
      expect(flightsim.motorBurnoutMass(m)).toBeCloseTo(0.06, 4);
    });
    it("total only", function() {
      const m = {
        totalWeight: 0.1
      };
      expect(flightsim.motorBurnoutMass(m)).toBeCloseTo(0.05, 4);
    });
    it("propellant only", function() {
      const m = {
        propellantWeight: 0.04
      };
      expect(flightsim.motorBurnoutMass(m)).toBeCloseTo(0.04, 4);
    });
    it("measured burnout", function() {
      // the delay and ejection charge are still there at burnout
      expect(flightsim.motorBurnoutMass({ totalWeight: 0.1, propellantWeight: 0.04, burnoutWeight: 0.055 })).toBeCloseTo(0.06, 9);
      expect(flightsim.motorBurnoutMass({ totalWeight: 0.1, burnoutWeight: 0.055 })).toBe(0.055);
      expect(flightsim.motorBurnoutMass({ propellantWeight: 0.04, burnoutWeight: 0.055 })).toBe(0.055);
    });
    it("neither", function() {
      const m = {};
      expect(flightsim.motorBurnoutMass(m)).toBe(0.0);
    });
  });
  describe("motorRecoveredMass", function() {
    it("measured burnout", function() {
      expect(flightsim.motorRecoveredMass({ totalWeight: 0.1, propellantWeight: 0.04, burnoutWeight: 0.055 })).toBe(0.055);
    });
    it("not measured", function() {
      expect(flightsim.motorRecoveredMass({ totalWeight: 0.1, propellantWeight: 0.04 })).toBeCloseTo(0.06, 9);
    });
  });

  describe("Generic Rocket on M1939", function() {
    let rocket;
    it("rocket", function() {
      rocket = {
        bodyDiameter: 6.2,
        bodyDiameterUnit: 'in',
        weight: 27.0,
        weightUnit: 'lb',
        cd: 0.5,
        guideLength: 12.0,
        guideLengthUnit: 'ft'
      };
    });
    let motor;
    it("motor", function() {
      motor = {
        designation: 'M1939W',
        commonName: 'M1939',
        diameter: 0.098,
        length: 0.732,
        totalWeight: 8.988,
        propellantWeight: 5.719,
      };
    });
    let data;
    it("simfile", function() {
      const simfile = {
        format: 'RockSim',
        data: '<engine-database>\n' +
              '<engine-list>\n' +
              '<engine FDiv="10" FFix="1" FStep="-1." Isp="198.19" Itot="10339.8" Type="reloadable" auto-calc-cg="1" auto-calc-mass="1" avgThrust="1477.12" burn-time="7." cgDiv="10" cgFix="1" cgStep="-1." code="M1939W" delays="1000" dia="98." exitDia="0." initWt="8844.5" len="751." mDiv="10" mFix="1" mStep="-1." massFrac="60.15" mfg="Aerotech" peakThrust="2084.16" propWt="5320." tDiv="10" tFix="1" tStep="-1." throatDia="0.">\n' +
              '<data>\n' +
              '<eng-data cg="375.5" f="1.33" m="5320." t="0."/>\n' +
              '<eng-data cg="375.5" f="1806.56" m="5273.49" t="0.1"/>\n' +
              '<eng-data cg="375.5" f="1881.42" m="4799.11" t="0.6"/>\n' +
              '<eng-data cg="375.5" f="1982.79" m="4103.24" t="1.3"/>\n' +
              '<eng-data cg="375.5" f="2062.09" m="3478.89" t="1.9"/>\n' +
              '<eng-data cg="375.5" f="2079.71" m="3265.79" t="2.1"/>\n' +
              '<eng-data cg="375.5" f="2084.16" m="2730.2" t="2.6"/>\n' +
              '<eng-data cg="375.5" f="1982.79" m="1997.82" t="3.3"/>\n' +
              '<eng-data cg="375.5" f="1696.38" m="1240.62" t="4.1"/>\n' +
              '<eng-data cg="375.5" f="1145.58" m="436.393" t="5.2"/>\n' +
              '<eng-data cg="375.5" f="991.37" m="216.494" t="5.6"/>\n' +
              '<eng-data cg="375.5" f="176.23" m="36.2693" t="6.2"/>\n' +
              '<eng-data cg="375.5" f="0." m="0." t="7."/>\n' +
              '</data>\n' +
              '</engine>\n' +
              '</engine-list>\n' +
              '</engine-database>\n'
      };
      data = parsers.parseData(simfile.format, simfile.data, errors.print);
      expect(data).toBeDefined();
      const stats = analyze.stats(data, errors.print);
      expect(stats).toBeDefined();
      expect(stats.pointCount).toBe(13);
      expect(stats.maxThrust).toBeCloseTo(2084.2, 1);
      expect(stats.maxTime).toBeCloseTo(7.0, 1);
      expect(stats.avgThrust).toBeCloseTo(1585.6, 1);
      expect(stats.totalImpulse).toBeCloseTo(10339.8, 1);
      expect(stats.burnTime).toBeCloseTo(6.5, 1);
    });
    describe("simulation, standard params", function() {
      let result;
      it("simulateRocket", function() {
        expect(function() {
          result = flightsim.simulateRocket(rocket, motor, data, errors.print);
        }).not.toThrow();
        expect(result).toBeDefined();
      });
      it("inputs", function() {
        expect(result.inputs).toBeDefined();
        expect(result.inputs.bodyDiameter).toBeCloseTo(0.157, 3);
        expect(result.inputs.cd).toBe(0.5);
        expect(result.inputs.guideLength).toBeCloseTo(3.66, 2);
        expect(result.inputs.motorInitialMass).toBeCloseTo(motor.totalWeight, 2);
        expect(result.inputs.motorBurnoutMass).toBeCloseTo(motor.totalWeight - motor.propellantWeight, 2);
        expect(result.inputs.loadedInitialMass).toBeCloseTo(12.247 + motor.totalWeight, 2);
        expect(result.inputs.motorTotalImpulse).toBeCloseTo(10339.8, 1);
      });
      it("result", function() {
        expect(result.liftoffTime).toBeCloseTo(0.0, 1);
        expect(result.burnoutTime).toBeCloseTo(7.0, 1);
        expect(result.burnEnd).toBeCloseTo(6.527, 2);
        expect(result.apogeeTime).toBeCloseTo(26.8, 1);
        expect(result.guideVelocity).toBeCloseTo(23.7, 1);
        expect(result.stableDist).toBeCloseTo(1.6, 1);
        expect(result.maxAcceleration).toBeCloseTo(88.2, 1);
        expect(result.maxVelocity).toBeCloseTo(365.3, 1);
        expect(result.maxMach).toBeCloseTo(1.08, 2);
        expect(result.transonicDrag).toBeCloseTo(0.73, 2);
        expect(result.burnoutAltitude).toBeCloseTo(1688.8, 1);
        expect(result.maxAltitude).toBeCloseTo(4085.3, 1);
        expect(result.integratedImpulse).toBeCloseTo(result.inputs.motorTotalImpulse, 1);
      });
    });
    describe("simulation, Black Rock", function() {
      // temperature: 35℃, altitude: 1207m
      const conditions = {
        temp: 35,
        baseAlt: 1207,
        stableVel: 20,
      };
      let result;
      it("simulateRocket", function() {
        expect(function() {
          result = flightsim.simulateRocket(rocket, motor, data, conditions, errors.print);
        }).not.toThrow();
        expect(result).toBeDefined();
      });
      it("inputs", function() {
        expect(result.inputs).toBeDefined();
        expect(result.inputs.bodyDiameter).toBeCloseTo(0.157, 3);
        expect(result.inputs.cd).toBe(0.5);
        expect(result.inputs.guideLength).toBeCloseTo(3.66, 2);
        expect(result.inputs.motorInitialMass).toBeCloseTo(motor.totalWeight, 2);
        expect(result.inputs.motorBurnoutMass).toBeCloseTo(motor.totalWeight - motor.propellantWeight, 2);
        expect(result.inputs.loadedInitialMass).toBeCloseTo(12.247 + motor.totalWeight, 2);
        expect(result.inputs.motorTotalImpulse).toBeCloseTo(10339.8, 1);
      });
      it("result", function() {
        expect(result.liftoffTime).toBeCloseTo(0.0, 1);
        expect(result.burnoutTime).toBeCloseTo(7.0, 1);
        expect(result.apogeeTime).toBeCloseTo(28.7, 1);
        expect(result.guideVelocity).toBeCloseTo(23.7, 1);
        expect(result.stableDist).toBeCloseTo(2.9, 1);
        expect(result.maxAcceleration).toBeCloseTo(89.6, 1);
        expect(result.maxVelocity).toBeCloseTo(380.4, 1);
        expect(result.maxMach).toBeCloseTo(1.10, 2);
        expect(result.transonicDrag).toBeCloseTo(0.74, 2);
        expect(result.burnoutAltitude).toBeCloseTo(1737.0, 1);
        expect(result.maxAltitude).toBeCloseTo(4579.8, 1);
        expect(result.integratedImpulse).toBeCloseTo(result.inputs.motorTotalImpulse, 1);
      });
    });
  });

  describe("thrust below weight after liftoff", function() {
    it("stays on the ground", function() {
      // a short kick, then a long tail too weak to hold the rocket up
      const data = { points: [
        { time: 0.05, thrust: 20 },
        { time: 0.1, thrust: 20 },
        { time: 0.15, thrust: 0.1 },
        { time: 10, thrust: 0.1 },
      ] };
      const result = flightsim.simulate({
        rocketMass: 0.1, bodyDiameter: 0.025, cd: 0.5, guideLength: 1,
        motorInitialMass: 0.02, motorBurnoutMass: 0.01,
      }, data);
      expect(result.maxAltitude).toBeGreaterThan(10);
      expect(result.burnoutAltitude).toBe(0);
      // apogee came during the burn, so its time is before burnout, not at it
      expect(result.apogeeTime).toBeGreaterThan(result.liftoffTime);
      expect(result.apogeeTime).toBeLessThan(result.burnoutTime - 1);
    });
  });

  describe("coastAt", function() {
    // step the coast from burnout on with the simulator's own air and drag, to compare
    function stepTo(result, time) {
      const { inputs } = result, mass = inputs.rocketMass + inputs.motorBurnoutMass, dt = 0.001;
      let vel = 0, alt = result.maxAltitude;
      for (let t = 0; t < Math.abs(time); t += dt) {
        const { G, rho } = flightsim.calculateParams(alt, 20, 0),
              drag = 0.5 * rho * inputs.cd * Math.PI * Math.pow(inputs.bodyDiameter / 2, 2) * vel * vel / mass;
        // falling, drag slows the rocket; going back in time from apogee, it was faster by as much
        vel += (time > 0 ? G - drag : G + drag) * dt;
        alt -= vel * dt;
      }
      return { velocity: vel, altitude: alt };
    }

    const result = flightsim.simulate({
      rocketMass: 1.5, bodyDiameter: 0.066, cd: 0.55, guideLength: 1.5, motorInitialMass: 0.2, motorBurnoutMass: 0.1,
    }, { points: [{ time: 0.05, thrust: 120 }, { time: 1.5, thrust: 110 }, { time: 1.6, thrust: 0 }] });

    [-4, -2, -1, 1, 2, 4].forEach(offset => {
      it(`matches stepping through the flight ${offset}s from apogee`, function() {
        const at = flightsim.coastAt(result, undefined, result.apogeeTime + offset),
              stepped = stepTo(result, offset);
        expect(Math.abs(at.velocity / stepped.velocity - 1)).toBeLessThan(0.01);
        expect(Math.abs(at.altitude - stepped.altitude)).toBeLessThan(1);
      });
    });

    it("is stopped at apogee", function() {
      expect(flightsim.coastAt(result, undefined, result.apogeeTime)).toEqual({ velocity: 0, altitude: result.maxAltitude });
    });

    it("is on the ground long after apogee, and never faster than the simulation", function() {
      expect(flightsim.coastAt(result, undefined, result.apogeeTime + 100).altitude).toBe(0);
      expect(flightsim.coastAt(result, undefined, result.apogeeTime - 100).velocity).toBe(result.maxVelocity);
    });
  });

  describe("input validation", function() {
    const data = { points: [
      { time: 0.1, thrust: 10 },
      { time: 1, thrust: 10 },
      { time: 1.1, thrust: 0 },
    ] };
    const good = {
      rocketMass: 0.1, bodyDiameter: 0.025, cd: 0.5, guideLength: 1,
      motorInitialMass: 0.02, motorBurnoutMass: 0.01,
    };

    function run(changes, motorData) {
      const calls = [];
      const result = flightsim.simulate(Object.assign({}, good, changes), motorData || data,
                                        (code, msg) => calls.push({ code, msg }));
      return { result, calls };
    }

    it("accepts good inputs", function() {
      const { result, calls } = run({});
      expect(calls).toEqual([]);
      expect(result.maxAltitude).toBeGreaterThan(0);
    });

    [
      ['rocketMass', 'missing dry weight for rocket'],
      ['bodyDiameter', 'missing body diameter for rocket'],
      ['cd', 'missing coefficient of drag for rocket'],
      ['guideLength', 'missing launch guide length'],
    ].forEach(([field, msg]) => {
      [undefined, NaN, 0, -1, '1'].forEach(value => {
        it("stops on " + field + " of " + String(value), function() {
          const { result, calls } = run({ [field]: value });
          expect(result).toBeUndefined();
          expect(calls).toEqual([{ code: errors.BAD_ROCKET_INFO, msg }]);
        });
      });
    });

    it("reports missing motor weights but still simulates", function() {
      const { result, calls } = run({ motorInitialMass: undefined, motorBurnoutMass: 0 });
      expect(calls).toEqual([
        { code: errors.BAD_MOTOR_INFO, msg: 'missing motor initial weight' },
        { code: errors.BAD_MOTOR_INFO, msg: 'missing motor burnout weight' },
      ]);
      expect(result).toBeDefined();
      expect(result.inputs.motorInitialMass).toBe(0);
      expect(result.inputs.motorBurnoutMass).toBe(0);
      expect(result.inputs.loadedInitialMass).toBe(good.rocketMass);
    });

    it("stops on an invalid thrust curve", function() {
      const { result, calls } = run({}, { points: [] });
      expect(result).toBeUndefined();
      expect(calls.map(c => c.code)).toContain(errors.BAD_MOTOR_DATA);
    });

    it("does not need an error callback", function() {
      expect(flightsim.simulate(Object.assign({}, good, { cd: 0 }), data)).toBeUndefined();
    });

    it("uses default conditions for bad altitude and temperature", function() {
      const base = run({}).result;
      const calls = [];
      const result = flightsim.simulate(Object.assign({}, good), data, { baseAlt: NaN, temp: 'warm', stableVel: 15 },
                                        (code, msg) => calls.push({ code, msg }));
      expect(calls).toEqual([]);
      expect(result.maxAltitude).toBeCloseTo(base.maxAltitude, 6);
    });

    it("never leaves the ground with thrust below weight", function() {
      const { result, calls } = run({ rocketMass: 10 });
      expect(calls).toEqual([]);
      expect(result.maxAltitude).toBe(0);
      expect(result.maxVelocity).toBe(0);
      expect(result.apogeeTime).toBeCloseTo(result.burnoutTime, 1);
    });
  });
});
