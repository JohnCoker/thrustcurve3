"use strict";

const xmlparser = require("xml-parser"),
      svg = require("..");

function oneLine(image) {
  const text = image.render(),
      lines = text.split(/\n */);
  expect(lines.length).toBe(3);
  return xmlparser(lines[1]).root;
}

describe("svg", function() {
  describe("module", function() {
    it("format", function() {
      expect(svg.format).toBe('image/svg+xml');
    });
    it("Image", function() {
      expect(typeof svg.Image).toBe('function');
    });
  });
  describe("stroke", function() {
    const image = new svg.Image(100, 100);
    it("draw", function() {
      image.strokeStyle = 'orange';
      image.lineWidth = 3;
      image.moveTo(10, 5);
      image.lineTo(90, 95);
      image.stroke();
    });
    it("validate", function() {
      const xml = oneLine(image);
      expect(xml.name).toBe('polyline');
      expect(xml.attributes.points).toBe('10,5 90,95');
      expect(xml.attributes.stroke).toBe('orange');
      expect(xml.attributes['stroke-width']).toBe('3');
      expect(xml.attributes.fill).toBe('none');
      expect(xml.children.length).toBe(0);
    });
  });
  describe("fill", function() {
    const image = new svg.Image(100, 100);
    it("draw", function() {
      image.fillStyle = 'lime';
      image.moveTo(10, 5);
      image.lineTo(90, 95);
      image.lineTo(10, 95);
      image.closePath();
      image.fill();
    });
    it("validate", function() {
      const xml = oneLine(image);
      expect(xml.name).toBe('polyline');
      expect(xml.attributes.points).toBe('10,5 90,95 10,95 10,5');
      expect(xml.attributes.fill).toBe('lime');
      expect(xml.attributes.stroke).toBe('none');
      expect(xml.children.length).toBe(0);
    });
  });
  describe("strokeRect", function() {
    const image = new svg.Image(100, 100);
    it("draw", function() {
      image.strokeStyle = 'pink';
      image.lineWidth = 2;
      image.strokeRect(10, 5, 80, 90);
    });
    it("validate", function() {
      const xml = oneLine(image);
      expect(xml.name).toBe('rect');
      expect(xml.attributes.x).toBe('10');
      expect(xml.attributes.width).toBe('80');
      expect(xml.attributes.height).toBe('90');
      expect(xml.attributes.stroke).toBe('pink');
      expect(xml.attributes['stroke-width']).toBe('2');
      expect(xml.attributes.fill).toBe('none');
      expect(xml.children.length).toBe(0);
    });
  });
  describe("fillRect", function() {
    const image = new svg.Image(100, 100);
    it("draw", function() {
      image.fillStyle = 'blue';
      image.fillRect(10, 5, 80, 90);
    });
    it("validate", function() {
      const xml = oneLine(image);
      expect(xml.name).toBe('rect');
      expect(xml.attributes.x).toBe('10');
      expect(xml.attributes.y).toBe('5');
      expect(xml.attributes.width).toBe('80');
      expect(xml.attributes.height).toBe('90');
      expect(xml.attributes.fill).toBe('blue');
      expect(xml.attributes.stroke).toBe('none');
      expect(xml.children.length).toBe(0);
    });
  });
  describe("strokeCircle", function() {
    const image = new svg.Image(100, 100);
    it("draw", function() {
      image.strokeStyle = 'green';
      image.lineWidth = 5;
      image.strokeCircle(50, 55, 40);
    });
    it("validate", function() {
      const xml = oneLine(image);
      expect(xml.name).toBe('circle');
      expect(xml.attributes.cx).toBe('50');
      expect(xml.attributes.cy).toBe('55');
      expect(xml.attributes.r).toBe('40');
      expect(xml.attributes.stroke).toBe('green');
      expect(xml.attributes['stroke-width']).toBe('5');
      expect(xml.attributes.fill).toBe('none');
      expect(xml.children.length).toBe(0);
    });
  });
  describe("strokeCircle title", function() {
    const image = new svg.Image(100, 100);
    it("draw", function() {
      image.strokeStyle = 'green';
      image.lineWidth = 5;
      image.strokeCircle(50, 55, 40, 'hello, world');
    });
    it("validate", function() {
      const xml = oneLine(image);
      expect(xml.name).toBe('circle');
      expect(xml.attributes.cx).toBe('50');
      expect(xml.attributes.cy).toBe('55');
      expect(xml.attributes.r).toBe('40');
      expect(xml.attributes.stroke).toBe('green');
      expect(xml.attributes['stroke-width']).toBe('5');
      expect(xml.attributes.fill).toBe('none');
      expect(xml.children.length).toBe(1);
      expect(xml.children[0].name).toBe('title');
      expect(xml.children[0].content).toBe('hello, world');
    });
  });
  describe("fillCircle", function() {
    const image = new svg.Image(100, 100);
    it("draw", function() {
      image.fillStyle = 'green';
      image.fillCircle(50, 55, 40);
    });
    it("validate", function() {
      const xml = oneLine(image);
      expect(xml.name).toBe('circle');
      expect(xml.attributes.cx).toBe('50');
      expect(xml.attributes.cy).toBe('55');
      expect(xml.attributes.r).toBe('40');
      expect(xml.attributes.fill).toBe('green');
      expect(xml.attributes.stroke).toBe('none');
      expect(xml.children.length).toBe(0);
    });
  });
  describe("fillCircle title", function() {
    const image = new svg.Image(100, 100);
    it("draw", function() {
      image.fillStyle = 'green';
      image.fillCircle(50, 55, 40, 'hello, world');
    });
    it("validate", function() {
      const xml = oneLine(image);
      expect(xml.name).toBe('circle');
      expect(xml.attributes.cx).toBe('50');
      expect(xml.attributes.cy).toBe('55');
      expect(xml.attributes.r).toBe('40');
      expect(xml.attributes.fill).toBe('green');
      expect(xml.attributes.stroke).toBe('none');
      expect(xml.children.length).toBe(1);
      expect(xml.children[0].name).toBe('title');
      expect(xml.children[0].content).toBe('hello, world');
    });
  });
  describe("fillText", function() {
    describe("default", function() {
      const image = new svg.Image(100, 100);
      it("draw", function() {
	expect(image.font).toBe('10pt Helvetica');
	image.fillText('hello world', 10, 20);
      });
      it("validate", function() {
	const xml = oneLine(image);
	expect(xml.name).toBe('text');
	expect(xml.attributes.x).toBe('10');
	expect(xml.attributes.y).toBe('20');
	expect(xml.attributes.fill).toBe('black');
	expect(xml.attributes['font-style']).toBeUndefined();
	expect(xml.attributes['font-weight']).toBeUndefined();
	expect(xml.attributes['font-size']).toBe('10pt');
	expect(xml.attributes['font-family']).toBe('Helvetica');
	expect(xml.children.length).toBe(0);
	expect(xml.content).toBe('hello world');
      });
    });
    describe("outlined", function() {
      const image = new svg.Image(100, 100);
      it("draw", function() {
	expect(image.textOutline).toBeUndefined();
	image.textOutline = 'white';
	image.fillText('hello world', 10, 20);
	image.textOutline = null;
	image.fillText('plain', 10, 40);
      });
      it("validate", function() {
	const root = xmlparser(image.render()).root;
	const t = root.children;
	expect(t[0].attributes.stroke).toBe('white');
	expect(t[0].attributes['stroke-width']).toBe('3');
	expect(t[0].attributes['stroke-linejoin']).toBe('round');
	expect(t[0].attributes['paint-order']).toBe('stroke');
	expect(t[1].attributes.stroke).toBeUndefined();
	expect(t[1].attributes['paint-order']).toBeUndefined();
      });
    });
    describe("gray italic right", function() {
      const image = new svg.Image(100, 100);
      it("draw", function() {
	image.font = 'italic 12px Arial';
	expect(image.font).toBe('italic 12px Arial');
	image.textAlign = 'right';
	image.fillStyle = 'gray';
	image.fillText('hello world', 10, 20);
      });
      it("validate", function() {
	const xml = oneLine(image);
	expect(xml.name).toBe('text');
	expect(xml.attributes.x).toBe('10');
	expect(xml.attributes.y).toBe('20');
	expect(xml.attributes.fill).toBe('gray');
	expect(xml.attributes['text-anchor']).toBe('end');
	expect(xml.attributes['font-style']).toBe('italic');
	expect(xml.attributes['font-weight']).toBeUndefined();
	expect(xml.attributes['font-size']).toBe('12px');
	expect(xml.attributes['font-family']).toBe('Arial');
	expect(xml.children.length).toBe(0);
	expect(xml.content).toBe('hello world');
      });
    });
  });
  describe("empty", function() {
    let image;
    it("construct", function() {
      image = new svg.Image(200, 100);
      expect(image).toBeDefined();
      expect(image.width).toBe(200);
      expect(image.height).toBe(100);
    });
    it("render", function() {
      const text = image.render();
      expect(text).toBeDefined();
      const lines = text.split(/\n\s*/);
      expect(lines.length).toBe(2);
      expect(lines[0]).toMatch(/^<svg/);
      expect(lines[1]).toMatch(/<\/svg>\s*$/);
    });
  });
  describe("example", function() {
    // https://en.wikipedia.org/wiki/Scalable_Vector_Graphics#Example
    let image;
    it("construct", function() {
      image = new svg.Image(250, 250);
      expect(image).toBeDefined();
      expect(image.width).toBe(250);
      expect(image.height).toBe(250);
    });
    it("fillRect", function() {
      image.fillStyle = 'lime';
      image.fillRect(25, 25, 200, 200);
    });
    it("strokeRect", function() {
      image.strokeStyle = 'pink';
      image.strokeWidth = 4;
      image.strokeRect(25, 25, 200, 200);
    });
    it("fillCircle", function() {
      image.fillStyle = 'orange';
      image.fillCircle(125, 125, 75);
    });
    it("polyline", function() {
      image.strokeStyle = 'red';
      image.strokeWidth = 6;
      image.moveTo(50, 150);
      image.lineTo(50, 200);
      image.lineTo(200, 200);
      image.lineTo(200, 100);
      image.stroke();
    });
    it("line", function() {
      image.strokeStyle = 'blue';
      image.strokeWidth = 2;
      image.beginPath();
      image.moveTo(50, 50);
      image.lineTo(200, 200);
      image.stroke();
    });
    it("render", function() {
      const text = image.render();
      expect(text).toBeDefined();
      const xml = xmlparser(text).root;
      expect(xml.name).toBe('svg');
      expect(xml.attributes.width).toBe('250');
      expect(xml.attributes.height).toBe('250');
      expect(xml.attributes.viewBox).toBe('0 0 250 250');
      expect(xml.children.length).toBe(5);
      expect(xml.children[0].name).toBe('rect');
      expect(xml.children[1].name).toBe('rect');
      expect(xml.children[2].name).toBe('circle');
      expect(xml.children[3].name).toBe('polyline');
      expect(xml.children[4].name).toBe('polyline');
    });
  });
  describe("text", function() {
    let image;
    it("construct", function() {
      image = new svg.Image(300, 200);
      expect(image).toBeDefined();
      expect(image.width).toBe(300);
      expect(image.height).toBe(200);
    });
    it("rect", function() {
      image.strokeRect(25, 25, 275, 150);
    });
    it("fillText", function() {
      image.fillStyle = 'orange';
      image.textAlign = 'left';
      image.fillText('top/left', 0, 15);
      image.fillStyle = 'blue';
      image.textAlign = 'right';
      image.fillText('top/right', 300, 15, 'end');
      image.fillStyle = 'green';
      image.textAlign = 'center';
      image.fillText('bottom/center', 150, 190, 'middle');
    });
    it("fillTextVert", function() {
      image.fillColor = 'red';
      image.fillTextVert('left vert', 15, 100, 'middle');
    });
    it("render", function() {
      const text = image.render();
      expect(text).toBeDefined();
      const xml = xmlparser(text).root;
      expect(xml.name).toBe('svg');
      expect(xml.attributes.width).toBe('300');
      expect(xml.attributes.height).toBe('200');
      expect(xml.attributes.viewBox).toBe('0 0 300 200');
      expect(xml.children.length).toBe(5);
      expect(xml.children[0].name).toBe('rect');
      for (let i = 1; i < xml.children.length; i++)
	expect(xml.children[i].name).toBe('text');
    });
  });
  describe("group simple", function() {
    let image;
    it("construct", function() {
      image = new svg.Image(300, 200);
      expect(image).toBeDefined();
      expect(image.width).toBe(300);
      expect(image.height).toBe(200);
    });
    it("beginG", function() {
      image.beginG('g1', 'group one');
    });
    it("rects", function() {
      image.strokeRect(25, 25, 275, 150);
      image.fillRect(100, 100, 200, 100);
    });
    it("endG", function() {
      image.endG();
    });
    it("render", function() {
      const text = image.render();
      expect(text).toBeDefined();
      const xml = xmlparser(text).root;
      expect(xml.name).toBe('svg');
      expect(xml.attributes.width).toBe('300');
      expect(xml.attributes.height).toBe('200');
      expect(xml.attributes.viewBox).toBe('0 0 300 200');
      expect(xml.children.length).toBe(1);
      const child = xml.children[0];
      expect(child.name).toBe('g');
      expect(child.attributes.id).toBe('g1');
      expect(child.attributes.title).toBe('group one');
      expect(child.children.length).toBe(2);
      expect(child.children[0].name).toBe('rect');
      expect(child.children[1].name).toBe('rect');
    });
  });
  describe("group complete", function() {
    let image;
    it("construct", function() {
      image = new svg.Image(300, 200);
      expect(image).toBeDefined();
      expect(image.width).toBe(300);
      expect(image.height).toBe(200);
    });
    it("beginG", function() {
      image.beginG({
	id: 'g2',
	title: 'group two',
	class: 'grpcls',
	style: 'color: blue'
      });
    });
    it("rects", function() {
      image.strokeRect(25, 25, 275, 150);
      image.fillRect(100, 100, 200, 100);
    });
    it("endG", function() {
      image.endG();
    });
    it("render", function() {
      const text = image.render();
      expect(text).toBeDefined();
      const xml = xmlparser(text).root;
      expect(xml.name).toBe('svg');
      expect(xml.attributes.width).toBe('300');
      expect(xml.attributes.height).toBe('200');
      expect(xml.attributes.viewBox).toBe('0 0 300 200');
      expect(xml.children.length).toBe(1);
      const child = xml.children[0];
      expect(child.name).toBe('g');
      expect(child.attributes.id).toBe('g2');
      expect(child.attributes.title).toBe('group two');
      expect(child.attributes.class).toBe('grpcls');
      expect(child.attributes.style).toBe('color: blue');
      expect(child.children.length).toBe(2);
      expect(child.children[0].name).toBe('rect');
      expect(child.children[1].name).toBe('rect');
    });
  });
  describe("link", function() {
    let image;
    it("construct", function() {
      image = new svg.Image(300, 200);
      expect(image).toBeDefined();
      expect(image.width).toBe(300);
      expect(image.height).toBe(200);
    });
    it("beginA", function() {
      image.beginA('http://foo.com/');
    });
    it("rects", function() {
      image.strokeRect(25, 25, 275, 150);
      image.fillRect(100, 100, 200, 100);
    });
    it("endA", function() {
      image.endA();
    });
    it("render", function() {
      const text = image.render();
      expect(text).toBeDefined();
      const xml = xmlparser(text).root;
      expect(xml.name).toBe('svg');
      const child = xml.children[0];
      expect(child.name).toBe('a');
      expect(child.attributes.href).toBe('http://foo.com/');
      expect(child.children.length).toBe(2);
      expect(child.children[0].name).toBe('rect');
      expect(child.children[1].name).toBe('rect');
    });
  });

  describe("more", function() {
    it("size falls back to 1 for bad values, and parses strings", function() {
      const bad = new svg.Image('x', -3);
      expect([bad.width, bad.height]).toEqual([1, 1]);
      const strings = new svg.Image('300', '200.5');
      expect([strings.width, strings.height]).toEqual([300, 200.5]);
    });

    it("format", function() {
      expect(svg.Image.format).toBe('image/svg+xml');
      expect(new svg.Image(1, 1).format).toBe('image/svg+xml');
    });

    it("styles read back what was set", function() {
      const image = new svg.Image(10, 10);
      image.fillStyle = 'red';
      image.strokeStyle = 'blue';
      expect(image.fillStyle).toBe('red');
      expect(image.strokeStyle).toBe('blue');
    });

    it("line width parses and has a minimum", function() {
      const image = new svg.Image(10, 10);
      image.lineWidth = '2.5';
      expect(image.lineWidth).toBe(2.5);
      image.lineWidth = 0;
      expect(image.lineWidth).toBe(0.01);
      image.lineWidth = 'wide';
      expect(image.lineWidth).toBe(0.01);
    });

    it("text alignment uses SVG names", function() {
      const image = new svg.Image(10, 10);
      [['right', 'end'], ['end', 'end'], ['center', 'middle'], ['middle', 'middle'], ['left', 'start'], ['x', 'start']]
        .forEach(([set, got]) => {
          image.textAlign = set;
          expect(image.textAlign).toBe(got);
        });
    });

    it("font parts", function() {
      const image = new svg.Image(10, 10);
      image.font = 'italic bold 10pt Helvetica Neue';
      expect(image.font).toBe('italic bold 10pt Helvetica Neue');
      image.font = '12px';
      expect(image.font).toBe('12px');
      image.font = '';
      expect(image.font).toBe('');
      image.font = null;
      expect(image.font).toBe('');
    });

    it("text escapes and carries the font", function() {
      const image = new svg.Image(10, 10);
      image.fillStyle = 'a&"b';
      image.font = 'italic bold 10pt Helvetica Neue';
      image.fillText('x<y & z', 1, 2);
      const text = oneLine(image);
      expect(text.attributes.fill).toBe('a&amp;&quot;b');
      expect(text.attributes['font-style']).toBe('italic');
      expect(text.attributes['font-weight']).toBe('bold');
      expect(text.attributes['font-family']).toBe('Helvetica Neue');
      expect(text.content).toBe('x&lt;y &amp; z');
    });

    it("fill draws a shape for each moveTo, and closePath returns to its start", function() {
      const image = new svg.Image(10, 10);
      image.beginPath();
      image.moveTo(0, 0);
      image.lineTo(1, 1);
      image.lineTo(2, 0);
      image.closePath();
      image.moveTo(5, 5);
      image.lineTo(6, 6);
      image.fill();
      const lines = image.render().split('\n').filter(l => /<polyline/.test(l));
      expect(lines.map(l => /points="([^"]*)"/.exec(l)[1])).toEqual(['0,0 1,1 2,0 0,0', '5,5 6,6']);
    });

    it("a line without a moveTo starts there", function() {
      const image = new svg.Image(10, 10);
      image.beginPath();
      image.lineTo(3, 4);
      image.lineTo(5, 6);
      image.stroke();
      expect(image.render()).toContain('points="3,4 5,6"');
    });

    it("stroked rectangle", function() {
      const image = new svg.Image(10, 10);
      image.strokeStyle = 'green';
      image.strokeRect(1, 2, 3, 4);
      const rect = oneLine(image);
      expect(rect.attributes).toEqual(jasmine.objectContaining({
        x: '1', y: '2', width: '3', height: '4', stroke: 'green', fill: 'none',
      }));
    });

    it("groups and links nest and escape", function() {
      const image = new svg.Image(10, 10);
      image.beginG({ id: 'g', title: 'a "b"', class: 'c', style: 'opacity:1' });
      image.beginA('/x?a=1&b=2');
      image.endA();
      image.endG();
      image.beginG();
      image.endG();
      const root = xmlparser(image.render()).root;
      const g = root.children[0];
      expect(g.attributes).toEqual({ id: 'g', title: 'a &quot;b&quot;', class: 'c', style: 'opacity:1' });
      expect(g.children[0].name).toBe('a');
      expect(g.children[0].attributes.href).toBe('/x?a=1&amp;b=2');
      expect(root.children[1].attributes).toEqual({});
    });
  });
});
