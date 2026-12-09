/* Forced smooth animated scrolling via requestAnimationFrame (works even with OS reduced-motion) */
(function () {
  'use strict';

  var animId = null;
  var SCROLL_DURATION_MS = 650;

  function getHeaderOffset() {
    var header = document.querySelector('.topbar');
    return (header ? header.getBoundingClientRect().height : 0) + 16;
  }

  function stopScrollAnimation() {
    if (animId !== null) {
      cancelAnimationFrame(animId);
      animId = null;
    }
  }

  function easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  function smoothScrollToY(targetY, duration) {
    stopScrollAnimation();
    var root = document.documentElement;
    var maxScroll = Math.max(0, root.scrollHeight - window.innerHeight);
    var endY = Math.min(maxScroll, Math.max(0, targetY));
    var startY = window.scrollY || window.pageYOffset || root.scrollTop || 0;
    var delta = endY - startY;

    if (Math.abs(delta) < 1) {
      window.scrollTo(0, endY);
      return;
    }

    // Temporarily ensure CSS scroll-behavior cannot hijack per-frame JS steps
    var prevBehavior = root.style.scrollBehavior;
    root.style.scrollBehavior = 'auto';

    var startTime = performance.now();
    var dur = typeof duration === 'number' && duration > 0 ? duration : SCROLL_DURATION_MS;

    function step(now) {
      var elapsed = now - startTime;
      var progress = Math.min(1, elapsed / dur);
      var eased = easeInOutCubic(progress);
      var currentY = Math.round(startY + delta * eased);
      window.scrollTo(0, currentY);
      if (progress < 1) {
        animId = requestAnimationFrame(step);
      } else {
        window.scrollTo(0, endY);
        root.style.scrollBehavior = prevBehavior;
        animId = null;
      }
    }

    animId = requestAnimationFrame(step);
  }

  function setActiveNavLink(selector) {
    var navLinks = document.querySelectorAll('.qnav-link');
    navLinks.forEach(function (link) {
      var ref = link.getAttribute('href') || link.getAttribute('data-target');
      link.classList.toggle('active', ref === selector);
    });
  }

  function scrollToTarget(selector) {
    if (!selector || selector === '#') return false;
    if (selector === '#top') {
      smoothScrollToY(0, SCROLL_DURATION_MS);
      return true;
    }
    var target = null;
    try {
      target = document.querySelector(selector);
    } catch (e) {
      return false;
    }
    if (!target) return false;

    var offset = getHeaderOffset();
    var rect = target.getBoundingClientRect();
    var currentScroll = window.scrollY || window.pageYOffset || document.documentElement.scrollTop || 0;
    var targetY = currentScroll + rect.top - offset;
    smoothScrollToY(targetY, SCROLL_DURATION_MS);
    return true;
  }

  // Cancel scripted scroll immediately if user manually interacts
  window.addEventListener('wheel', stopScrollAnimation, { passive: true });
  window.addEventListener('touchstart', stopScrollAnimation, { passive: true });
  window.addEventListener('keydown', function (e) {
    if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].indexOf(e.key) !== -1) {
      stopScrollAnimation();
    }
  });

  // Attach click handlers for all section navigation links/buttons (zero toast popups)
  document.addEventListener('click', function (e) {
    var trigger = e.target.closest('a[href^="#"], [data-target^="#"]');
    if (!trigger) return;
    var selector = trigger.getAttribute('href') || trigger.getAttribute('data-target');
    if (!selector || selector.length < 2 || /^#track-/.test(selector)) return;

    if (scrollToTarget(selector)) {
      e.preventDefault();
      if (trigger.classList.contains('qnav-link')) {
        setActiveNavLink(selector);
      }
      try {
        history.replaceState(null, '', selector);
      } catch (err) {}
    }
  });

  // Sync active nav underline cleanly while scrolling
  var sections = Array.prototype.slice.call(document.querySelectorAll('.qnav-link')).map(function (link) {
    var sel = link.getAttribute('href') || link.getAttribute('data-target');
    var el = sel ? document.querySelector(sel) : null;
    return el ? { sel: sel, el: el } : null;
  }).filter(Boolean);

  if (sections.length) {
    var spyTimer = null;
    window.addEventListener('scroll', function () {
      if (spyTimer) return;
      spyTimer = setTimeout(function () {
        spyTimer = null;
        var threshold = getHeaderOffset() + 40;
        var current = sections[0].sel;
        for (var i = 0; i < sections.length; i++) {
          if (sections[i].el.getBoundingClientRect().top <= threshold) {
            current = sections[i].sel;
          }
        }
        setActiveNavLink(current);
      }, 80);
    }, { passive: true });
  }
})();
