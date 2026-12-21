/**
 * Return user preferences stored in the global state.
 */
function prefs() {
  return window.$tcprefs || {};
}

/*
 * Bootstrap 3 leaves out how far the page is scrolled when it finds the position of an SVG element,
 * so popovers on graphs would be that much too high. Those opened by a tap go where it was instead,
 * since a thrust curve can be as large as the screen.
 */
(function(popover) {
  const getPosition = popover.getPosition;
  popover.getPosition = function(element) {
    if (!element && this.tapPosition)
      return this.tapPosition;
    const target = element || this.$element;
    const position = getPosition.call(this, target);
    return target[0] instanceof SVGElement ? $.extend(position, target.offset()) : position;
  };
})($.fn.popover.Constructor.prototype);

/**
 * Set up dataTables behavior on a rendered HTML table.
 * @function
 * @param {string} selector CSS selector for table
 * @param {object} [options] optional config for DataTable plugin
 * @param {boolean} [options.expand] double number of displayed rows for tall browser
 * @param {function} [next] function called after table is set up
 */
function setupTable(selector, options, next) {
  $(document).ready(function() {
    if (!options) options = {};
    const table = $(selector);
    let pageLength = (options.expand && $(window).height() > 900) ? 20 : 10;
    const numRows = table.find('tbody tr').length;
    const gadgets = options.bPaginate === false ? false : numRows > pageLength;

    if (typeof prefs().tablePageLen === 'number')
      pageLength = prefs().tablePageLen;

    const opts = _.extend({
      columnDefs: [{targets: 'no-sort', orderable: false}],

      bPaginate: true,
      lengthMenu: [
        [ 10, 20, 50, -1 ],
        [ '10', '20', '50', 'all' ]
      ],
      pageLength: pageLength,

      searching: gadgets,
      info: gadgets,
      paging: gadgets,
    }, options);

    const dt = table.DataTable(opts);
    updateLinks();

    if (next)
      next(dt);

    if (options.bPaginate == null || options.bPaginate === true) {
      let priorLen = pageLength;
      window.onbeforeprint = e => {
        if (dt.page.len() > 0)
          priorLen = dt.page.len();
        dt.page.len(-1).draw('page');
      };
      window.onafterprint = e => {
        dt.page.len(priorLen).draw('page');
      };
    }
  });
}

/**
 * Open a page with these motors, or tell the user if there are too many.
 * @function
 * @param {string} path page that takes "motors" parameters
 * @param {string[]} ids motor IDs
 */
function openMotors(path, ids) {
  const max = window.$maxMotorChoices;
  if (ids.length > max)
    window.alert(`Choose at most ${max} motors (${ids.length} are chosen).`);
  else
    window.location = path + '?' + ids.map(id => 'motors=' + id).join('&');
}

/**
 * Let the user choose motors with the check boxes in a table, whose values are motor IDs.
 * Motors stay chosen on other pages of the table or when they don't match its filter.
 * The check box in the header chooses every motor that matches the filter, on all pages, or none of them
 * if they were all chosen. It shows a dash if only some of the matching motors are chosen, including on other pages.
 * The elements with IDs "compare" and "merge", if on the page, open those pages with the chosen motors.
 * @function
 * @param {object} dt DataTable, as passed to the setupTable callback
 * @param {function} [changed] called with the number of motors chosen, initially and after each change
 * @return {function} chooses only the motors whose table row passes a test
 */
function setupMotorChoices(dt, changed) {
  const matching = { search: 'applied' };
  const all = $(dt.table().header()).find('input[type=checkbox]');
  const boxes = rows => $(dt.rows(rows).nodes()).find('input[type=checkbox]');
  const chosen = () => boxes().filter(':checked');

  function update() {
    const matched = boxes(matching);
    const count = matched.filter(':checked').length;
    all.prop({
      checked: count > 0 && count === matched.length,
      indeterminate: count > 0 && count < matched.length,
    });
    if (changed)
      changed(chosen().length);
  }

  function openWith(path, min, tooFew) {
    return e => {
      e.preventDefault();
      const ids = chosen().get().map(box => box.value);
      if (ids.length < min)
        window.alert(tooFew);
      else
        openMotors(path, ids);
    };
  }

  boxes().on('change', update);
  all.on('change', () => {
    boxes(matching).prop('checked', all.is(':checked'));
    update();
  });
  dt.on('search.dt', update);
  $('#compare').on('click', openWith('/motors/compare.html', 2, 'Choose two or more motors from the list above.'));
  $('#merge').on('click', openWith('/motors/merge.html', 1, 'Choose one or more motors from the list above.'));
  update();

  return test => {
    boxes().prop('checked', function() {
      return test($(this).closest('tr'));
    });
    update();
  };
}

/**
 * How the page was last pressed ("mouse", "touch" or "pen"), since click events don't say in every browser.
 */
let lastPointer;

/**
 * Graph popover opened by a tap, which stays open until the next tap outside it.
 */
let tappedPopover;

function closeTappedPopover() {
  if (tappedPopover)
    tappedPopover.hide();
  tappedPopover = null;
}

/**
 * Move a positioned element up or down as needed to be within the window, or at its top if it is too tall to fit.
 * @param {jQuery} element
 */
function keepOnScreen(element) {
  const { top, bottom } = element[0].getBoundingClientRect();
  element.css('top', '+=' + Math.max(-top, Math.min(0, window.innerHeight - bottom)));
}

document.addEventListener('pointerdown', e => {
  lastPointer = e.pointerType;
}, true);
// unlike a click, sent for taps on any element in iOS, and unlike pointerdown, not sent when scrolling
document.addEventListener('pointerup', e => {
  // the graph itself handles taps on it
  if (tappedPopover && !tappedPopover.graph.contains(e.target) && !tappedPopover.tip()[0].contains(e.target))
    closeTappedPopover();
});

/**
 * How far from part of a graph a tap can be, in CSS pixels, so that each has room for a finger.
 */
const TapDistance = 24;

/**
 * How far from part of a graph the mouse can be, in CSS pixels; less than for a tap, since it is more exact.
 */
const MouseDistance = 10;

/**
 * Get how far a point in the window is from what is drawn for part of a graph. Lines are measured to the
 * line itself, since the box around a thrust curve is most of the graph, and anything else to its box.
 * @param {Element} part group or link with shapes and text in it
 * @param {number} x
 * @param {number} y
 * @return {number} distance in CSS pixels
 */
function distanceToPart(part, x, y) {
  const toBox = ({ left, right, top, bottom }) =>
    Math.hypot(Math.max(left - x, 0, x - right), Math.max(top - y, 0, y - bottom));
  const toSegment = (a, b) => {
    const dx = b.x - a.x, dy = b.y - a.y;
    const along = ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1);
    const t = Math.min(1, Math.max(0, along));
    return Math.hypot(a.x + t * dx - x, a.y + t * dy - y);
  };
  const toLine = line => {
    const toScreen = line.getScreenCTM();
    const points = Array.from(line.points, point => point.matrixTransform(toScreen));
    return Math.min(...points.slice(1).map((point, i) => toSegment(points[i], point)));
  };
  return Math.min(...Array.from(part.children, shape =>
    shape instanceof SVGPolylineElement ? toLine(shape) : toBox(shape.getBoundingClientRect())));
}

/**
 * Find which part of a graph a mouse or touch event is for: the one it is on, or else the nearest within reach.
 * @param {Element[]} parts
 * @param {MouseEvent} e
 * @param {number} reach the most distance, in CSS pixels
 * @return {Element|undefined}
 */
function nearestPart(parts, e, reach) {
  return parts.find(part => part.contains(e.target)) ||
    parts.map(part => ({ part, distance: distanceToPart(part, e.clientX, e.clientY) }))
         .filter(({ distance }) => distance <= reach)
         .sort((a, b) => a.distance - b.distance)[0]?.part;
}

/**
 * Show a popover for each of these parts of an inline graph or its legend: beside it while it is the nearest to the mouse,
 * or where a tap was that it is the nearest to on a touch screen. A click goes on to the part's own link or
 * click handlers, but a tap does not; the popover has a link to follow instead.
 * @param {jQuery} parts elements of one graph, such as the points, or the links in one legend
 * @param {object} options the functions are called with the element as "this"
 * @param {function} options.title returns the heading
 * @param {function} options.content returns the jQuery element to go below the heading
 * @param {function} options.link returns where a click goes: { href, text, hint }, with the text of
 * the link for touch screens and the hint for the mouse
 * @param {string|function} [options.placement] side of the element for the mouse, as for Bootstrap popovers,
 * or returns it; the default is right
 * @param {Element} [options.graph] what the parts are in; the default is their SVG image
 * @return {jQuery} parts
 */
function graphPopovers(parts, { title, content, link, placement = 'right', graph = parts[0]?.ownerSVGElement }) {
  if (parts.length < 1)
    return parts;

  const popoverOf = part => $(part).data('bs.popover');
  // where it was tapped, or null for the mouse, whose popovers let it through to the graph under them
  const setTapPosition = (popover, position) => {
    popover.tapPosition = position;
    popover.tip().css('pointer-events', position ? '' : 'none');
  };

  let hoveredPart;
  const hover = part => {
    if (part === hoveredPart)
      return;
    if (hoveredPart) {
      const popover = popoverOf(hoveredPart);
      if (popover !== tappedPopover)
        popover.leave(popover);
    }
    hoveredPart = part;
    graph.style.cursor = part ? 'pointer' : '';
    if (part) {
      closeTappedPopover();
      const popover = popoverOf(part);
      setTapPosition(popover, null);
      popover.enter(popover);
    }
  };
  // touch screens send these around each tap
  graph.addEventListener('pointermove', e => {
    if (e.pointerType !== 'touch')
      hover(nearestPart(parts.get(), e, MouseDistance));
  });
  graph.addEventListener('pointerleave', e => {
    if (e.pointerType !== 'touch')
      hover();
  });

  const tap = e => {
    const part = nearestPart(parts.get(), e, TapDistance);
    const popover = part && popoverOf(part);
    const wasOpen = popover === tappedPopover;
    closeTappedPopover();
    if (popover && !wasOpen) {
      setTapPosition(popover, { left: e.pageX, top: e.pageY, width: 0, height: 0 });
      popover.show();
      keepOnScreen(popover.tip());
      popover.graph = graph;
      tappedPopover = popover;
    }
  };
  // before the parts get the event, so that a tap doesn't follow their links
  graph.addEventListener('click', e => {
    // the detail is zero from the keyboard
    if (lastPointer === 'touch' && e.detail !== 0) {
      e.preventDefault();
      e.stopPropagation();
      tap(e);
    } else if (hoveredPart && !hoveredPart.contains(e.target)) {
      // beside the part, so pass the click on to it, along with any modifier keys
      e.stopPropagation();
      hoveredPart.dispatchEvent(new MouseEvent('click', e));
    }
  }, true);

  return parts.css('cursor', 'pointer')
              .popover({
                container: 'body',
                viewport: { selector: 'body', padding: 8 },
                trigger: 'manual',
                html: true,
                delay: 50,
                placement: function() {
                  if (!this.tapPosition)
                    return typeof placement == 'function' ? placement.call(this.$element[0]) : placement;
                  // whichever side of the finger has more room
                  return this.tapPosition.top - window.scrollY > window.innerHeight / 2 ? 'top' : 'bottom';
                },
                title: title,
                content: function() {
                  const { href, text, hint } = link.call(this);
                  const follow = popoverOf(this).tapPosition ?
                    $('<a class="follow"/>').attr('href', href).text(text) :
                    $('<small/>').text(hint);
                  return content.call(this).add(follow);
                },
              });
}

/**
 * Load the SVG images of the targeted img tags and replace the image tag with the contents inline,
 * or show the image if that isn't possible. Give the tags a "data-src" instead of a "src", so that
 * the browser doesn't load the image as well, and a width and height to leave room for it.
 * @param {string} selector CSS selector for table
 * @param {function} [loaded] called with the SVG root element after inlining
 * @see https://snippetlib.com/jquery/replace_all_svg_images_with_inline_svg
 */
function inlineSVG(selector, loaded) {
  $(document).ready(function() {
    $(selector).each(function() {
      const img = $(this),
          imgID = img.attr('id'),
          imgClass = img.attr('class'),
          imgURL = img.attr('data-src');

      $.get(imgURL, function(data) {
        // get the SVG root element
        let svg = $(data).find('svg');
        if (svg.length > 0) {
          if (typeof imgID == 'string')
            svg = svg.attr('id', imgID);
          if (typeof imgClass == 'string')
            svg = svg.attr('class', imgClass + ' replaced-svg');
          // the charts stretch to fill their size, which distorts them where styles limit the height
          svg.attr('preserveAspectRatio', 'xMidYMid meet');

          img.replaceWith(svg);
          updateLinks();

          if (loaded)
            loaded(svg);
        } else {
          img.attr('src', imgURL);
        }
      }).fail(() => img.attr('src', imgURL));
    });
  });
}

/*
 * Set up the "form-actions" row of a long form. On phones it is pinned to the bottom of the screen, which looks like the
 * end of the form, so its "more-below" link shows as long as there are fields below. The link scrolls by a screen,
 * but not past the last field. Opening or closing extra fields moves the end of the form, which the observer also notices.
 */
function setupFormActions() {
  const actions = $('.form-actions'), more = actions.find('.more-below');
  const end = $('<div></div>').insertBefore(actions)[0];
  const start = () => {
    const pinned = actions.outerHeight();
    // the end counts as seen once it is above the buttons, however far above
    new IntersectionObserver(([entry]) => more.prop('hidden', entry.isIntersecting), { rootMargin: `100000px 0px -${pinned}px 0px` })
      .observe(end);
    more.on('click', () => {
      const visible = window.innerHeight - pinned;
      const isStill = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      window.scrollBy({
        // less than a screen, so that the last field that showed still does
        top: Math.min(visible - 60, end.getBoundingClientRect().top - visible + 1),
        behavior: isStill ? 'auto' : 'smooth',
      });
    });
  };
  // the row has no height while the whole form is folded
  const folded = actions.closest('.collapse:not(.in)');
  if (folded.length > 0)
    folded.one('shown.bs.collapse', start);
  else
    start();
}

/**
 * Turn a drop zone into an upload of one rocket design file.
 * The document listeners run first so the browser does not open the dropped file.
 * @param {string} zone CSS selector for the drop target
 * @param {string} form CSS selector for the multipart form that posts the file
 */
function setupDesignDrop(zone, form) {
  const box = $(zone),
      upload = $(form);

  if (box.length !== 1 || upload.length !== 1)
    return;

  document.addEventListener('dragover', function(e) { e.preventDefault(); }, true);
  document.addEventListener('drop', function(e) { e.preventDefault(); }, true);

  $(document).ready(function() {
    let input = upload.find('input[type=file]'),
        sending = false;

    // The edit form shows the input as its first field, associated with this
    // upload form by the form attribute.
    if (input.length !== 1) {
      const id = upload.attr('id');
      if (id)
        input = $('input[type=file][form="' + id + '"]');
    }
    if (input.length !== 1)
      return;

    function inside(target) {
      return target === box[0] || $.contains(box[0], target);
    }

    function sendForm() {
      if (sending)
        return;
      sending = true;
      upload[0].submit();
    }

    function submitFile(file) {
      if (file == null)
        return;
      try {
        const transfer = new DataTransfer();
        sending = true;
        transfer.items.add(file);
        input[0].files = transfer.files;
        upload[0].submit();
      } catch (err) {
        sending = false;
        window.alert('Choose the design file with the link instead.');
      }
    }

    $(document).on('dragenter dragover', function(e) {
      const dt = e.originalEvent && e.originalEvent.dataTransfer;
      e.preventDefault();
      box.toggleClass('dragover', inside(e.target));
      if (dt)
        dt.dropEffect = inside(e.target) ? 'copy' : 'none';
    });
    $(document).on('drop', function(e) {
      const dt = e.originalEvent && e.originalEvent.dataTransfer,
          files = dt && dt.files;
      e.preventDefault();
      box.removeClass('dragover');
      if (!inside(e.target) || files == null || sending)
        return;
      if (files.length !== 1) {
        window.alert('Drop a single design file.');
        return;
      }
      submitFile(files[0]);
    });
    input.on('change', function() {
      if (this.files && this.files.length === 1)
        sendForm();
    });
  });
}

/**
 * Set up gadgets related to viewing a thrust curve SVG image in a page.
 * Mostly this includes a way to change the units, but also some cosmetics.
 */
function thrustCurve(div) {
  $(document).ready(function() {
    const img = div.find('img');
    const origUrl = img.attr('src');
    const toolbar = $('<div class="btn-toolbar pull-right" role="toolbar" aria-label="force units">' +
                    '<div class="btn-group btn-group-sm" role="group">' +
                    '<button type="button" class="btn btn-default" title="Newtons">N</button>' +
                    '<button type="button" class="btn btn-default" title="pounds force">lbf</button>' +
                    '</div></div>');
    toolbar.css({ 'margin-top': '-1em' });
    toolbar.find('button').on('click', function(e) {
      e.preventDefault();
      img.attr('src', origUrl + '?unit=' + this.innerText);
    });
    div.append(toolbar);
  });
}

/*
 * The button beside a web site field opens what has been entered, so that it can be checked before saving.
 */
$(document).on('click', '.website .test', function(e) {
  e.preventDefault();
  const site = $(this).closest('.input-group').find('input').val().trim();
  if (site)
    window.open(site, '_blank');
});

/*
 * Have the service worker save pages for when there is no connection (see sw.js).
 * It has to be told about a page that was loaded before it was running, such as on a user's first visit.
 */
if ('serviceWorker' in navigator) {
  // it may have taken control of the page since, so having a controller does not mean that it saw the page load
  const [navigation] = performance.getEntriesByType('navigation');
  const isUnseen = !navigation?.workerStart;
  window.addEventListener('load', async () => {
    try {
      await navigator.serviceWorker.register('/sw.js');
      const { active } = await navigator.serviceWorker.ready;
      if (isUnseen)
        active.postMessage({ type: 'viewed', href: window.location.href });
    } catch (err) {
      console.warn('pages will not be saved', err);
    }
  });
}

/**
 * When this copy of the page was saved, if it is shown because the site could not be reached.
 * @function
 * @return {Date} undefined if the page came from the site
 */
function savedDate() {
  const saved = document.documentElement.dataset.saved;
  return saved && new Date(saved);
}

/**
 * Show above the page that the site could not be reached, until it can be (see checkConnection).
 * @function
 * @param {string} message what is shown instead
 * @return {jQuery} the alert, for anything to add to it
 */
function offlineAlert(message) {
  const text = `No connection: ${message}`;
  return $('<div id="offline" class="alert alert-info hidden-print" role="status"></div>')
    .text(text)
    .data('message', text)
    .prependTo('body > .container');
}

$(document).ready(() => {
  // the page that lists what is saved has its own message
  if (savedDate() && !$('#saved-list').length)
    offlineAlert(`this is a copy saved ${savedDate().toLocaleDateString(undefined, { dateStyle: 'medium' })}.`);
});

/**
 * Send the service worker a message and get its reply.
 * @param {object} message see sw.js
 * @return {Promise<any>} does not resolve if the browser cannot save pages
 */
async function askServiceWorker(message) {
  const { active } = await navigator.serviceWorker.ready;
  return new Promise(resolve => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = e => resolve(e.data);
    active.postMessage(message, [port2]);
  });
}

/**
 * Get the motors and guide results that are saved.
 * @function
 * @return {Promise<object[]>} see listSaved in sw.js; does not resolve if the browser cannot save pages
 */
async function savedPages() {
  return 'serviceWorker' in navigator ? askServiceWorker({ type: 'list' }) : [];
}

/** Whether the site was there as far as is known, which decides if links to pages that are not saved are dimmed. */
let isConnected = savedDate() == null;

/** The full address of a link, which may be a point on a graph. */
function linkAddress({ href }) {
  return href.baseVal == null ? href : new URL(href.baseVal, window.location).href;
}

/**
 * Dim the links to pages that are not saved while there is no connection, with the alert to match.
 * They can still be clicked, since the connection may be back before that is noticed.
 * Nothing changes until the service worker is running, since there are no saved pages before that.
 * Call this after adding links to the page.
 * @function
 */
async function updateLinks() {
  // tables only have the rows of the current page in the document
  const rows = $($.fn.dataTable.tables({ api: true }).rows().nodes());
  const links = $('a').add(rows.find('a')).filter((i, link) => /^https?:/.test(linkAddress(link)) && !link.matches('[href^="#"]'));
  const undim = () => links.filter('.not-saved').removeClass('not-saved').removeAttr('aria-describedby');
  if (isConnected || !('serviceWorker' in navigator)) {
    undim();
    updateOfflineAlert();
    return;
  }

  const hrefs = [...new Set(links.get().map(linkAddress))];
  const saved = new Set(await askServiceWorker({ type: 'check', hrefs }));
  // it may be back by now
  if (isConnected)
    return;
  updateOfflineAlert();
  undim();
  // for screen readers
  if (!$('#not-saved').length)
    $('<span id="not-saved" hidden>not saved</span>').appendTo('body');
  links.filter((i, link) => !saved.has(linkAddress(link))).addClass('not-saved').attr('aria-describedby', 'not-saved');
}

/**
 * Show or update the alert about the connection. On a page that came from the site, it says why links are dimmed and
 * where the saved pages are, while there is no connection. A saved page has its own message, except while it can be replaced.
 */
function updateOfflineAlert() {
  const shown = $('#offline');
  if (isConnected && savedDate())
    shown.text('You’re back online. ')
         .append($('<a class="alert-link">Show the current page</a>').attr('href', window.location.href));
  else if (isConnected)
    shown.remove();
  else if (savedDate())
    shown.text(shown.data('message'));
  else if (!shown.length) {
    const alert = offlineAlert('dimmed links may not open. ').addClass('connection-lost');
    // unless this is the page that lists them
    if (!$('#saved-list').length)
      alert.append('<a class="alert-link" href="/motors/saved.html">Show saved pages</a>');
  }
}

/** Milliseconds from the start of one check for whether the connection is back to the next. */
const ConnectionInterval = 15000;
/** Milliseconds before checking again after each failure, until there have been enough to say that there is no connection. */
const RetryDelays = [2000, 5000];
/** Milliseconds to wait for an answer, which can take a while when the server has just started or is busy. */
const CheckPatience = 15000;
let connectionTimer, latestCheck;

/**
 * Find out whether the site can be reached, and update the links and alert if that changed. The browser only knows
 * whether the device has a network, not if it gets anywhere. Checks again after a failure until the site is back,
 * except while the page is hidden, when phones suspend the network. A new check replaces one in progress.
 * @function
 * @param {number} failures how many checks in a row failed just before this one
 */
async function checkConnection(failures = 0) {
  clearTimeout(connectionTimer);
  if (document.hidden)
    return;
  const check = latestCheck = { started: Date.now() };
  // the service worker leaves HEAD requests alone; refusing the request still takes a connection
  const isReached = await fetch('/sw.js', { method: 'HEAD', cache: 'no-store', signal: AbortSignal.timeout(CheckPatience) })
    .then(response => response.status < 500, () => false);
  if (check !== latestCheck || document.hidden && !isReached)
    return;
  const isKnown = isReached || failures >= RetryDelays.length;
  if (isKnown && isReached !== isConnected) {
    isConnected = isReached;
    updateLinks();
  }
  if (!isReached) {
    const delay = RetryDelays[failures] ?? check.started + ConnectionInterval - Date.now();
    connectionTimer = setTimeout(() => checkConnection(failures + 1), delay);
  }
}

$(document).ready(() => {
  updateLinks();
  if (!isConnected)
    connectionTimer = setTimeout(checkConnection, ConnectionInterval);
  else if (!navigator.onLine)
    checkConnection();
});
for (const type of ['online', 'offline'])
  window.addEventListener(type, () => checkConnection());
// such as when the phone was asleep on the way to the launch site
document.addEventListener('visibilitychange', () => checkConnection());
